# TrailDeck Architecture

## Layers

```
Browser (React SPA, Vercel)
  │  fetch (Bearer JWT)          ▲ presigned PUT/GET (300s)
  ▼                              │
Express API (Render) ────────────┘
  ├─ routes/        HTTP handlers, Zod validation, ownership checks
  ├─ services       documentProcessor, indexing, rag, missingDocuments,
  │                 caseIntelligence (aggregation), caseTimeline
  ├─ ai/            provider.js (summaries/extraction chat), embeddings.js
  ├─ chunking.js    deterministic text chunker
  └─ storage.js     Neon S3-compatible bucket (presigned URLs)
        │
        ▼
PostgreSQL (Neon) via Prisma — pgvector for embeddings
Gemini API (@google/genai) — summaries, grounded answers, embeddings
```

- **Frontend** (`client/`): React + Vite + Tailwind, role-aware routing with
  a lawyer workspace layout and a separate minimal portal layout.
- **Backend** (`server/`, ES modules): Express 5 routers per resource;
  Zod schemas in sibling modules (`cases.js`, `clients.js`, `hearings.js`,
  …); one shared Prisma client; standard error schema
  `{ error: { code, message, details[] } }` on every failure.
- **Data**: PostgreSQL (Neon) + Prisma ORM; object bytes in a private
  Neon S3-compatible bucket; vectors in `DocumentChunk.embedding`.

## Entity relationships (ER)

```mermaid
erDiagram
    User ||--o{ Client : "lawyerClients"
    User ||--o| Client : "portalClient (userId)"
    User ||--o{ Case : "lawyerCases"
    User ||--o{ Hearing : "lawyerHearings"
    User ||--o{ ClientInvite : "lawyerInvites"
    Client ||--o{ Case : cases
    Client ||--o{ ClientInvite : invites
    Client |o--|| User : "portalUser (linked account)"
    Case ||--o{ Document : documents
    Case ||--o{ ChatMessage : chatMessages
    Case ||--o{ Hearing : hearings
    Case ||--o{ MissingDocumentDismissal : dismissals
    Document ||--o{ DocumentChunk : chunks
```

Key constraints: `Client.userId` unique (one portal account per client);
`Case` unique `(lawyerId, caseNumber)`; `Document.objectKey` unique;
`DocumentChunk` unique `(documentId, chunkIndex)` with cascade delete from
`Document`; `ClientInvite.tokenHash` unique; hearings and clients restrict
deletion (no cascade of legal records).

## Authentication & authorization

- Passwords: bcryptjs (10 rounds); login does a dummy compare for unknown
  emails (timing equalization).
- JWT (HS256, `JWT_SECRET`, default 1d expiry) carries only `sub` + `role`;
  `requireRole` re-reads the user row so deleted/demoted users lose access
  immediately. Stored by the SPA in `sessionStorage` (documented limitation).
- **Lawyers** self-register publicly (public registration creates LAWYER
  only). **Clients** exist only via invitation: lawyer creates a 7-day
  one-time token (SHA-256 hash stored), client accepts → CLIENT user +
  `Client.userId` link, atomically (see `docs/security.md`).
- Authorization model is *scoped queries*, not just role gates: every
  handler filters by `lawyerId` (from token) and parent ownership
  (case → document/hearing). Cross-owner access is indistinguishable from
  missing (404). Portal queries additionally scope by the linked Client
  record and require `sharedWithClient` for downloads.

## Document lifecycle

1. **Upload**: browser requests a signed PUT URL (server validates
   extension/MIME/size), uploads bytes **directly to storage**, then calls
   `complete`, where the server verifies size/content-type and magic bytes
   before registering the `Document` row. Mismatches are rejected and the
   object deleted.
2. **Processing** (`documentProcessor`): atomic claim
   (`PENDING/FAILED/COMPLETED → PROCESSING`) with a 20s heartbeat touching
   `updatedAt`; server-side read from storage; PDF text-layer or TXT
   extraction (scanned PDFs fail explicitly — no OCR); heuristic structured
   extraction; status persisted (`COMPLETED`/`FAILED` + safe `error`), and
   failed attempts increment `failureCount`. Stale claims (heartbeat silent
   >120s, e.g. after a crash) are atomically reclaimable by one retry.
3. **Indexing** (`indexing.js`): claim (`indexStatus → INDEXING`), chunk
   (~1000 chars, 150 overlap), embed all chunks, then **one transaction**
   deletes old chunks, inserts new ones (parameterized `::vector` casts),
   flips to `INDEXED`. Failures persist `FAILED` + safe `indexError` and
   keep prior chunks (retrieval filters to INDEXED documents only).
   Auto-runs after extraction when embeddings are configured; manual
   endpoint `POST .../index` for re-indexing.
4. **Summaries** are generated on demand with the same untrusted-data
   prompt pattern as RAG (JSON-mode, Zod-validated, never fabricated).

## RAG pipeline (Ask Your Case)

`POST /api/cases/:caseId/ask` → ownership → indexed-document check (409 if
none) → embed question (`RETRIEVAL_QUERY`) → pgvector cosine nearest
chunks **from that case only** (top 6, distance ≤ threshold, tuned to
0.40 by evaluation) → if none pass, fixed not-found answer with **no**
generation call → otherwise grounded generation from evidence only with
JSON `{answer, citations}` → Zod validation + citation subset enforcement
→ persist USER+ASSISTANT `ChatMessage` pair → respond with cited sources
(snippets, document names, page/chunk). Insufficient-evidence answers
(no citations + explicit gap statement) are accepted gracefully.
Questions/answers/document text are never logged.

## Semantic search

`GET /api/documents/semantic-search` embeds the query and runs the same
cosine retrieval across **all of the lawyer's cases**, INDEXED documents
only, paginated, with a wider distance cutoff (0.55) since it ranks
browsable results rather than gating an answer. Keyword search (`ILIKE`
over filename/extracted text/summary) remains available in the same UI.

## Storage flow & signed URLs

Bytes never transit the API server. Uploads/downloads use presigned URLs
(300s expiry, `Content-Type`/`Content-Length` bound on PUT, attachment
disposition on GET). The bucket is private; storage keys are opaque
(`cases/<caseId>/<uuid>`) and never exposed to clients (portal downloads
return only the signed URL). Bucket CORS must allow exactly the Vercel
production origin (see deployment runbook — production rule NOT VERIFIED
until a production bucket exists).

## pgvector & Neon design decisions

- `vector(768)` via Prisma `Unsupported("vector(768)")` — the typed client
  cannot read/write it, so all vector operations are parameterized raw SQL
  (`$n::vector` casts of validated finite literals, `<=>` cosine distance).
  This keeps one ORM for relational data without a driver dependency swap.
- Model `gemini-embedding-001` at 768 dims (Matryoshka truncation from
  3072) with **manual L2 normalization** (required for truncated dims on
  this model; verified live: raw norms ≈0.58 → 1.0).
- Pooled `DATABASE_URL` for app traffic, direct `DIRECT_URL` for
  migrations (Prisma `directUrl`), so DDL never fights PgBouncer pooling.
- `CREATE EXTENSION IF NOT EXISTS vector` is in the 4.3 migration; fresh
  databases provisioned from a schema baseline need the extension created
  first (documented in the runbook).
- No ANN index yet: sequential scan over a lawyer's chunks is fine at
  current scale; hnsw can be added by a later additive migration if
  measurements demand it.

## Tasks, document requests, sessions, audit (Phase 7)

- **Tasks** are lawyer-scoped rows with an optional case link (ownership
  verified at write time); status transitions maintain `completedAt`.
  Reminders are in-app only (dashboard due-today/overdue/upcoming +
  dedicated Tasks page) — computed from state on read, so there are no
  duplicate-reminder or notification-delivery concerns. No email/SMS.
- **Document requests** are lawyer→client workflow rows tied to one case +
  that case's client. Client files land in `quarantine/<uuid>` storage,
  are HEAD/magic-byte verified, then malware-scanned through the
  `VIRUS_SCANNER_*` command interface (`src/scanner.js`); unconfigured
  scanner ⇒ 503 fail-safe. Acceptance copies the object into
  `cases/<caseId>/<uuid>` as a private `Document` (`sharedWithClient`
  false) in one transaction with the submission/request status flips;
  rejection keeps the file + reason for a replacement cycle.
- **Sessions:** 15-minute JWT access (HttpOnly cookie + Bearer compat) with
  rotating, hash-stored refresh tokens (7 days, `/api/auth` path); replay
  revokes the family; cookie mutations require `x-csrf-protection: 1`.
  Logout revokes server-side.
- **Audit log:** append-only rows written by `src/audit.js` at security
  events (auth, sessions, invites, cases, documents, sharing, tasks,
  document requests); best-effort (never breaks the operation), content-free.
