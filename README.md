# TrailDeck

Legal case and document tracking platform with AI document intelligence,
case-scoped RAG answers, semantic search, hearings, tasks, document
requests, a lawyer dashboard, a restricted client portal, and printable
case reports.

**Not legal advice:** TrailDeck organizes records and summarizes what
documents say. AI-generated content is labelled, extracted content is
marked for verification, and nothing in the app assesses legal merit,
completeness, or strategy. Always verify against source documents.

## Features

- **Cases & clients**: lawyer-owned clients/cases with strict per-lawyer
  isolation; clients can be invited to a restricted portal account.
- **Documents**: direct-to-storage uploads (magic-byte verified),
  PDF/TXT text extraction, heuristic structured facts/dates, AI summaries,
  processing status with crash recovery (heartbeat + stale reclaim).
- **Semantic indexing**: deterministic chunking (~1000 chars, 150 overlap),
  Gemini embeddings (`gemini-embedding-001`, 768 dims, pgvector), atomic
  re-indexing.
- **Ask Your Case (RAG)**: grounded answers over one case's indexed
  documents with validated citations, a tuned similarity threshold, an
  explicit not-found path, and persisted chat history.
- **Search**: keyword search plus semantic (vector) search across a
  lawyer's own cases.
- **Hearings**: CRUD with status tracking, upcoming/past views.
- **Tasks**: priorities, due dates and completion workflow, with
  overdue/today/high-priority buckets on the dashboard.
- **Document requests**: lawyer-requested client uploads land in a
  quarantine prefix, are verified and malware-scanned (fail-closed when
  no scanner is configured), then accepted into the case as a private
  document or rejected with a reason for replacement.
- **Timeline**: case creation, uploads, hearings, and extracted dates
  ("Extracted, verify") on one chronological line.
- **Dashboard**: real counts, upcoming hearings, recent cases/documents/
  AI activity, and potentially-missing-document indicators (deterministic
  configured expectations — an organizational aid, not a legal claim).
- **Case report**: printable, provenance-labelled report per case.
- **Client portal**: invite-only CLIENT accounts see only their cases,
  scheduled hearings (date/court/purpose), explicitly shared documents,
  and their own document requests.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite 8, React Router, Tailwind CSS 4, custom SVG icons |
| Backend | Node.js (ES modules), Express 5, Zod, Helmet, express-rate-limit |
| Database | PostgreSQL (Neon) + Prisma ORM + pgvector |
| AI | Google Gemini (`@google/genai`): summaries/answers + embeddings |
| Storage | Neon S3-compatible bucket, presigned URLs (300s) |
| Auth | JWT (HS256) + bcryptjs; rotating refresh-token cookie sessions (15m access / 7d refresh); SHA-256-hashed invitations and refresh tokens; append-only audit log |
| Hosting | Vercel (frontend), Render (backend), Neon (data) |

## Architecture

See `docs/architecture.md` (layers, ER diagram, request flows, RAG/storage
design decisions), `docs/api.md` (complete API reference),
`docs/security.md` (authorization matrix and known limitations),
`docs/project-structure.md` (repository navigation guide), and
`docs/eval/` (evaluation evidence). Viva preparation: `docs/viva.md`.

## Setup

Prerequisites: Node ≥22, a Neon Postgres database (with pgvector available),
a Gemini API key (optional locally — AI features degrade gracefully without
one), and a Neon storage bucket (optional locally — document features need it).

```powershell
# Backend
cd server
copy .env.example .env   # fill DATABASE_URL, DIRECT_URL, JWT_SECRET, ...
npm install
npx prisma migrate deploy
npm run dev              # http://localhost:5000 (node --watch) or npm start

# Frontend (new terminal)
cd client
copy .env.example .env   # VITE_API_URL=http://localhost:5000
npm install
npm run dev              # http://localhost:5173
```

Seed a demo lawyer/client/case (password comes from your env, never a
default): `cd server; npx prisma db seed`.

## Environment variables

Server (names only — never commit values): `DATABASE_URL` (pooled),
`DIRECT_URL` (migrations), `JWT_SECRET` (≥32 random chars),
`JWT_EXPIRES_IN`, `CLIENT_URL` (exact frontend origin), `NODE_ENV`,
`PORT` (local only; Render assigns it), `GEMINI_API_KEY`,
`GEMINI_MODEL` (summary/answer model), `GEMINI_EMBEDDING_MODEL`,
`RAG_MAX_COSINE_DISTANCE`, `SEMANTIC_SEARCH_MAX_COSINE_DISTANCE`,
`NEON_STORAGE_ENDPOINT/REGION/BUCKET/ACCESS_KEY_ID/SECRET_ACCESS_KEY`,
`VIRUS_SCANNER_*` (malware scanner; uploads fail closed when unset),
and seed-only `SEED_LAWYER_EMAIL`, `SEED_LAWYER_PASSWORD`,
`SEED_INTEGRATION_LAWYERS` (dev test fixtures — never production).

Client: `VITE_API_URL` (build-time; redeploy to change).

## Run & test

```powershell
cd server; npm test                                        # mocked unit/route suite
cd server; npx vitest run --config vitest.integration.config.js  # real dev DB (writes RUN_ID records, cleans up)
cd client; npm run lint; npm run build
cd server; node scripts/spike-embeddings.js --apply        # live embedding spike (synthetic data)
cd server; node scripts/evaluate-rag.js                    # live RAG evaluation (synthetic data)
```

## Deployment

See `docs/deployment.md` for the exact runbook (Neon project/bucket →
baseline-or-deploy migrations → Render Free backend → Vercel frontend →
CORS/env wiring order → demo seed → smoke tests → rollback). Production
deployment is an explicit owner action; nothing deploys automatically.

## Limitations

- JWTs live in `sessionStorage` (XSS-sensitive; mitigated by CSP, not
  eliminated — see `docs/security.md`), mirrored alongside the HttpOnly
  refresh-token cookie session.
- Rate limits are in-memory per instance; the backend runs as a single
  Render instance. No distributed (Redis) store is configured.
- Client document uploads fail closed (503) until a malware scanner is
  installed and configured (`VIRUS_SCANNER_*`); no scanner is configured
  in any environment yet.
- No password-reset flow or lawyer MFA yet.
- Gemini free-tier terms may allow data use for product improvement —
  use paid keys for real matters.
- Scanned PDFs need a text layer (no OCR); DOC/DOCX/images are stored but
  not text-extracted.
- Orphaned uploads need the manual sweeper:
  `node scripts/cleanup-orphaned-uploads.js` (dry-run default).
- AI summaries/answers are interpretations requiring verification against
  source documents; the app never presents them as legal advice.

## Security notes

- Keep local `.env` files out of version control.
- Use your own strong `JWT_SECRET`; never use example values as real credentials.
- Do not commit database passwords, API keys, cloud credentials, or real user data.
- Do not use this system with real confidential client information until the
  production blockers in `docs/security.md` are cleared (scanner, paid AI
  configuration, production hardening review).

## Author

**Manaswini Kolantla** — B.Tech Computer Science and Engineering student.
