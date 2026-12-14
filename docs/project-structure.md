# TrailDeck — Project Structure & Navigation Guide

A map of the repository so you (or an examiner) can find any piece of
the system in seconds. Structure reflects the final Phase 1–7
implementation plus the final cleanup (unused `lucide-react`,
`cloudinary`, `multer`, `nodemon` dependencies and three dead exports
in `extraction.js` removed; migration history and `docs/progress/` /
`docs/claude/` historical folders preserved untouched).

## Folder tree

```
traildeck/
├── client/                      # React + Vite frontend
│   ├── index.html               # Fonts (Newsreader + DM Sans), root div
│   ├── vite.config.js
│   ├── vercel.json              # SPA rewrites for Vercel deployment
│   └── src/
│       ├── main.jsx             # Entry: router + auth provider mount
│       ├── App.jsx              # Route table (lawyer + portal layouts)
│       ├── auth.jsx             # Auth context, login/refresh/logout logic
│       ├── api.js               # fetch wrapper: token attach, 401→refresh retry
│       ├── *Api.js              # Per-resource API clients (cases, clients,
│       │                        #   documents, hearings, tasks, portal, ask…)
│       ├── apiQuery.js          # Shared query-string/pagination helpers
│       ├── formAccessibility.js # Label/input association helpers
│       ├── intelligenceLabels.js# Human labels for intelligence findings
│       ├── ai/summaries.js      # Client-side summary types/helpers
│       ├── index.css            # Design tokens + global styles (editorial theme)
│       ├── landing.css          # Landing-page-only styles
│       ├── components/
│       │   ├── AppLayout.jsx    # Lawyer workspace shell (sidebar/header)
│       │   ├── PortalLayout.jsx # Client portal shell
│       │   ├── AuthLayout.jsx   # Login/register split layout
│       │   ├── icons.jsx        # Custom inline-SVG icon set (no icon library)
│       │   ├── landing/         # Header, hero, features, preview, footer
│       │   └── …Section.jsx     # Case panels: Documents, Hearings, Tasks,
│       │                        #   Timeline, AskCasePanel, MissingDocuments,
│       │                        #   DocumentRequests (lawyer + portal variants)
│       └── pages/               # One file per screen (see below)
│
├── server/                      # Node.js + Express (ES modules) backend
│   ├── package.json             # "type": "module"; scripts: dev/start/test
│   ├── prisma/
│   │   ├── schema.prisma        # 14 models — the database design source of truth
│   │   └── migrations/          # 11 additive migrations + migration_lock.toml
│   ├── scripts/                 # Operational/eval scripts (see below)
│   └── src/
│       ├── server.js            # Boot: env validation, listen, graceful shutdown
│       ├── app.js               # Express app: middleware, mounts, error handler
│       ├── prisma.js            # Shared Prisma client instance
│       ├── auth.js              # JWT issue/verify, refresh hashing, requireAuth/requireRole, CSRF guard
│       ├── rateLimit.js         # Endpoint rate-limit definitions (in-memory)
│       ├── errors.js            # AppError + standard error envelope helpers
│       ├── audit.js             # Append-only AuditLog writer (best-effort)
│       ├── pagination.js        # Shared limit/offset parsing
│       ├── storage.js           # S3-compatible presigned PUT/GET, orphan sweep
│       ├── fileSignatures.js    # Magic-byte verification for uploads
│       ├── scanner.js           # Malware-scanner boundary (fail-safe 503 when unconfigured)
│       ├── documentProcessor.js # Extraction runs: heartbeat claim, stale recovery
│       ├── extraction.js        # PDF/TXT text extraction + structured facts
│       ├── extraction/info.js   # Heuristic structured-field parsing w/ provenance
│       ├── chunking.js          # Text → ~1000-char chunks, 150 overlap
│       ├── indexing.js          # Chunk embedding + transactional replacement
│       ├── cases.js / clients.js / documents.js / hearings.js / tasks.js
│       │                        # Shared domain schemas, selects, constants
│       ├── caseIntelligence.js  # Aggregation: dates, facts, conflicts (provenance-tagged)
│       ├── caseTimeline.js      # Unified per-case timeline builder
│       ├── missingDocuments.js  # Deterministic "potentially missing" rules
│       ├── documentRequests.js  # Shared request/submission logic
│       ├── ai/
│       │   ├── provider.js      # GeminiProvider (message normalisation, JSON mode)
│       │   ├── embeddings.js    # gemini-embedding-001 @768d, L2 norm, retries
│       │   ├── summaries.js     # On-demand document summarisation (validated JSON)
│       │   └── rag.js           # Retrieval (top-6, 0.40 gate), grounded answers, citation checks
│       ├── routes/              # One router per resource (see below)
│       └── test-support/        # realDb.js — integration-test fixtures/helpers
│
├── docs/
│   ├── college-project/         # report.md + viva-guide.md (new)
│   ├── api.md                   # Full endpoint reference
│   ├── architecture.md          # Layers, ER view, auth/RAG/storage decisions
│   ├── security.md              # Authorization matrix, findings, limitations
│   ├── deployment.md            # Runbook + approval-gated production checklist
│   ├── viva.md                  # Short viva notes (companion to viva-guide)
│   ├── demo-script.md / release-notes-v1.0.md / phase-4-evaluation.md
│   ├── demo/  redesign/  eval/  # Screenshots, demo recording, eval artefacts
│   └── progress/                # Historical phase notes (kept, untouched)
│
├── render.yaml                  # Render blueprint (Free backend, sync:false secrets)
├── README.md
└── AGENTS.md                    # Project system directives (stack/rules)
```

## Where to find things

### Frontend pages (`client/src/pages/`)
Landing, login/register (lawyer), accept-invite, dashboard, cases list +
form + profile, clients list + form + profile, document search,
tasks, printable case report, privacy/terms drafts, 404 — and the
client portal pair: `PortalCasesPage.jsx`, `PortalCasePage.jsx`.

### Frontend components (`client/src/components/`)
`AppLayout` (lawyer shell) and `PortalLayout` (client shell) frame all
pages; case-detail sections (Documents, Hearings, Tasks, Timeline, Ask,
MissingDocuments, DocumentRequests) render inside `CaseProfile.jsx`.
`icons.jsx` is the custom SVG set (Lucide was replaced and the
dependency removed in cleanup).

### Backend APIs (`server/src/routes/`)
One router per resource: `auth`, `cases`, `clients`, `documents`,
`documentProcessing`, `documentIndexing`, `documentSearch`,
`semanticSearch`, `documentIntelligence`, `infoExtraction`,
`aiSummaries`, `caseQuestions` (Ask), `hearings`, `caseTimeline`,
`caseIntelligence`, `dashboard`, `missingDocuments`, `caseReport`,
`tasks`, `documentRequests`, `portal`. Routers contain HTTP concerns
(auth, validation, status codes); shared domain logic lives one level
up in `server/src/*.js` and `server/src/ai/`.

### Database (`server/prisma/`)
`schema.prisma` — 14 models: User, Client, Case, Document,
DocumentChunk, ChatMessage, Hearing, MissingDocumentDismissal,
ClientInvite, Task, DocumentRequest, DocumentRequestSubmission,
RefreshToken, AuditLog. `migrations/` — 11 forward-only migrations,
latest `20261222120000_add_tasks_requests_sessions_audit`. **Never edit
an applied migration** (checksums); always add a new one.

### Authentication & security
- Tokens/sessions/CSRF: `server/src/auth.js`, `server/src/routes/auth.js`
- Authorization scoping: every route's `where` clauses +
  `server/src/routes/portal.js` (portal triple-scope)
- Validation: Zod schemas in `server/src/*.js` domain modules
- Rate limits: `server/src/rateLimit.js` (registered in `app.js`)
- Upload safety: `fileSignatures.js` (magic bytes), `scanner.js`
  (fail-closed scan), `storage.js` (presigned URLs)
- Audit trail: `audit.js` writers called from auth/case/document/
  sharing/task/request routes

### Document intelligence & RAG
`extraction.js` + `extraction/info.js` (text & structured facts) →
`documentProcessor.js` (claims/heartbeats/recovery) → `chunking.js` →
`ai/embeddings.js` (768-d vectors) → `indexing.js` (storage) →
`ai/rag.js` (Ask retrieval/grounding/citations) and
`routes/semanticSearch.js`. Evaluation: `server/scripts/evaluate-rag.js`.

### Scripts (`server/scripts/`)
`seed-demo-dataset.js` (gated synthetic demo data), `evaluate-rag.js`
(16-question live RAG eval), `spike-embeddings.js` (embedding spike,
dry-run default), `cleanup-orphaned-uploads.js` (storage orphan sweep
incl. `quarantine/`).

## Running locally

```powershell
# Backend (needs server/.env — see below)
cd server
npm install
npx prisma migrate deploy   # applies pending migrations to DATABASE_URL
npm run dev                 # node --watch, http://localhost:5000 (/health)

# Frontend (needs client/.env with VITE_API_BASE_URL)
cd ../client
npm install
npm run dev                 # Vite, http://localhost:5173
```

Tests: `cd server && npm test` (ordinary);
`npx vitest run --config vitest.integration.config.js` (real DB).
Client: `npm run lint`, `npm run build` in `client/`.

## Environment variables (names only — never commit values)

`.env` files are git-ignored; `.env.example` files list the names.

- **Server** (`server/.env`): `DATABASE_URL`, `JWT_SECRET`,
  `JWT_EXPIRES_IN`, `REFRESH_TOKEN_DAYS`, `PORT`, `NODE_ENV`,
  `FRONTEND_URL`/`CORS_ORIGIN`, `GEMINI_API_KEY`, storage
  `STORAGE_*`/`S3_*` settings, `SEMANTIC_SEARCH_MAX_COSINE_DISTANCE`,
  `VIRUS_SCANNER_ENABLED` + scanner binary settings, seed/demo gates
  (`SEED_*`).
- **Client** (`client/.env`): `VITE_API_BASE_URL`.

Production additionally validates required variables at boot
(`server/src/server.js`) and fails fast with variable **names** only —
values are never logged.

## Cleanup note (this pass)

Removed as demonstrably unused (zero imports/references, verified by
inventory scan + build/test re-run): client `lucide-react`; server
`cloudinary`, `multer`, `nodemon` (superseded by `node --watch`); three
dead exports in `server/src/extraction.js` (`SUPPORTED_MIME_TYPES`,
`createProcessingStatus`, `DOCUMENT_PROCESSING_STATUSES`). No routes,
features, migrations, tests, or deployment config were changed.
Historical `docs/progress/` (and any `claude/` folder) preserved per
instruction.
