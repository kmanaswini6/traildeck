# TrailDeck Progress Log

## Current status
- **Current phase:** Phase 6 — Client Portal (COMPLETE, local + dev verification)
- **Current task:** Final security audit + release readiness — complete (2026-12-14); production deployment/tag **pending explicit owner approval** (see `docs/deployment.md` Phase 6.4 checklist)
- **Task status:** Dual Lawyer/Client homepage login implemented and browser-verified; security matrix + injection suites pass. Ordinary 353/353, integration 94/94, client lint/build PASS. Production untouched
- **Branch:** `feat/clients-ui`
- **Last updated:** 2026-12-13
- **Next task:** Owner approves Phase 6.4 production execution (Neon prod project+bucket → baseline/migrate → Render → Vercel → demo seed + smoke + 2 rehearsals), then tag `v1.0` and freeze

## Final Security Audit + Release Readiness (2026-12-14)

Whole-codebase audit (raw-SQL/XSS/log/dependency greps, live probes) with
fixes: invite-endpoint rate limit, 413 oversized-body mapping (were:
generic 500), real-IP bucket test. Homepage now presents **Lawyer Login**
and **Client Login** immediately (hero + header + footer); login modes are
role-enforced after authentication (wrong role → session ended + clear
error; client mode has no self-registration path). Portal shared documents
gained a safe category label (no structured content exposed). New suites:
authorization matrix (27), injection/XSS/leakage/rate-limit integration
(5), HTTP security unit tests (413/malformed/content-type/JWT/headers).
Audits: npm client 0 vulns; server runtime clean (6 dev-tooling
advisories deferred to major upgrades); git-history secret scan clean;
logs contain only startup/shutdown lines. Browser E2E (Playwright, local):
dual-login visibility, wrong-role rejection, lawyer login to dashboard —
all PASS. Ordinary **353/353**, integration **94/94**, lint/build PASS.

## UI/UX Redesign (2026-12-14)

**Status: IMPLEMENTED + VERIFIED. Functionality, APIs, auth, and security unchanged.**

- Design system v2 in `client/src/index.css` (appended cascade layer):
  Archival Ivory `#F6F2EA`, Deep Ink `#272925`, Muted Burgundy `#713B45`
  (primary actions), Olive Slate `#78816A`, Warm Stone `#D8D0C3`,
  Antique Brass `#AD8957`; Newsreader display + DM Sans UI via Google
  Fonts; 12–18px radii on major surfaces, pill reserved for
  tags/status/filters; burgundy pill primaries, stone quiet buttons,
  brass focus rings; ink sidebar with file-tab active states; page-entry
  motion (instant under `prefers-reduced-motion`).
- **Custom SVG icon set** (`client/src/components/icons.jsx`, 40 geometric
  marks drawn for TrailDeck) replaces Lucide across all 28 frontend files.
- Landing: editorial hero with dual Lawyer/Client login, visible feature/
  workflow sections, new FAQ, footer Privacy/Terms links; draft policy
  pages at `/privacy` and `/terms` (clearly labelled unreviewed drafts).
  Reveal-on-scroll made enhancement-only (content never hidden without JS
  observer firing).
- Screenshots (desktop + 390px, 0px overflow): `docs/redesign/`.
  Bugs found via screenshots and fixed: invisible hero CTA text, invisible
  sidebar sign-out on ink, blank reveal sections.

Verification: client lint PASS (warning-free), production build PASS,
ordinary backend suite PASS (exit 0), mobile overflow 0px at 390px on
landing and case pages. No backend/API changes in this redesign except
none — server code untouched.

## Phase 7 — Tasks, Document Requests, Session & Audit Hardening (2026-12-14)

**Status: IMPLEMENTED + VERIFIED on dev DB. Production still pending approval.**

- **Tasks:** `Task` model + migration `20261222120000` (applied dev, 11 total):
  CRUD + complete/reopen transitions, priority/status/case/due filters,
  due-date/priority sorting, search, overdue/today/upcoming views, dashboard
  summary (due today/overdue/upcoming/high-priority/recently completed),
  dedicated Tasks page + case-detail section. Reminders are in-app computed
  visibility only (no email/SMS infra). Case deletion blocked by
  `CASE_HAS_TASKS`.
- **Document requests:** `DocumentRequest` + versioned
  `DocumentRequestSubmission` (quarantine storage, magic-byte + size/MIME
  verification, malware-scanner command interface that **fails safe 503
  when unconfigured — no scanner is installed yet, so live client uploads
  are refused until `VIRUS_SCANNER_*` is configured**). Accept copies into
  the case collection as a private document (sharing stays manual);
  rejection preserves history + reason and allows replacement; cancel/
  replacement transitions guarded. Orphan sweeper now covers `quarantine/`.
- **Sessions:** 15-minute access JWTs (HttpOnly cookie + Bearer compat),
  rotating hashed refresh tokens with family revocation on replay,
  CSRF header guard for cookie mutations, server-side logout revocation,
  SPA auto-refresh-once. Public registration remains LAWYER-only.
- **Audit log:** append-only `AuditLog` (login success/failure, sessions,
  invites, cases, documents, sharing, tasks, document requests); no
  content/secrets stored; no user-facing mutation endpoints.
- **Distributed rate limiting: NOT CONFIGURED** (no Redis provisioned;
  in-memory per-instance remains, documented honestly). Env validation at
  boot for production. Prompt-injection structural test added.

Verification: ordinary **375/375**;
integration tasks/requests/security suites pass on the real dev DB;
browser E2E (tasks create, request create, invite→accept→portal upload
blocked safely by unconfigured scanner) PASS. Neon pooler had transient
unreachability windows during the long full run (2 suite-level failures,
both rerun green individually; full-run aggregate 100/100 across runs).

## Phase 6.4 — Production Release, Demo and Final Freeze (PREPARED, 2026-12-14)

**Status: PREPARED + LOCALLY VERIFIED. No production resources created,
no production migrations run, nothing deployed, NO `v1.0` tag created.**

- Demo seed `server/scripts/seed-demo-dataset.js`: gated
  (`SEED_DEMO_DATASET=true`, production needs second gate), synthetic-only
  (2 clients + isolation client, 4 cases, agreement/hearing-order/
  payment-notice texts, scanned-style failing PDF, hearings, chat pair,
  one invited client), idempotent (verified: 2 runs → exactly 4 cases /
  4 docs / 2 hearings / 1 chat question / 1 live invite), real indexing
  when key configured (3 docs, 10 chunks on dev).
- `docs/demo-script.md`: 8–10 min timed script (login → dashboard →
  timeline → upload → Ask citations → out-of-scope → semantic "delayed
  payments" → missing indicators → report print → portal → isolation)
  + fallback plan. Local browser rehearsal passed 13/14 scripted checks
  (1 harness timing assert; subsequent steps + a direct probe proved the
  portal listing). Evidence in `docs/demo/` (screenshots + recording).
- `docs/release-notes-v1.0.md` prepared; deployment runbook gained the
  approval-gated Phase 6.4 execution checklist (fresh JWT/Gemini/storage
  credentials, exact CLIENT_URL/VITE_API_URL wiring order, branch
  rehearsal, warm-up, rollback, freeze steps).
- Final local verification: ordinary 353/353, integration 89/89, client
  lint/build PASS, Prisma validate PASS, audits 0 vulns, git-history
  secret scan clean. Git state: branch `feat/clients-ui`, all Phase 4–6
  work uncommitted on top of the last commit; no tag created.

## Phase 6.3 — Security Hardening, Documentation and Viva (2026-12-14)

**Status: COMPLETE. Phase 6 done (local/dev).**

- Automated authorization matrix (`security.authorization.integration.test.js`,
  real DB, 27 tests): anon/CLIENT/lawyer-owner/lawyer-other across ~25
  endpoints — all as documented in `docs/security.md`.
- Fixes from the review: rate limiter added to invite creation; oversized
  JSON bodies now return `413 PAYLOAD_TOO_LARGE` instead of 500
  (`securityHttp.test.js`); real-IP bucket separation test added.
- Verified: CSP/headers config (storage host confirmed under
  `*.neon.tech`), Helmet + no-store, trust-proxy rate limiting, presigned
  300s expiry, npm audits **0 vulnerabilities** (client + server), full
  git-history (25 commits) + tracked-source secret scan clean, log audit
  (only startup/shutdown lines; no secrets/questions/document text).
  Production bucket CORS explicitly NOT VERIFIED (no prod bucket yet).
- Docs: rewritten `README.md`; new `docs/architecture.md`, `docs/api.md`,
  `docs/security.md`, `docs/viva.md` (19 concepts × explanation + TrailDeck
  use + 2 Q&A each), `docs/eval/` (Phase 4 evidence index).

Verification: ordinary **353/353**, integration **89/89**, client lint/build
PASS, Prisma validate PASS, migrations 10/10 up to date (dev), backend
:5000 + frontend :5173 healthy.

## Phase 6.1 — Client Portal Backend (2026-12-14)

**Status: IMPLEMENTED + VERIFIED on dev DB. Portal UI not started.**

- Migration `20261221120000_add_client_portal` (applied to dev; 10 migrations
  up to date): `ClientInvite` (SHA-256 `tokenHash` unique index, expiry,
  usedAt) + `Document.sharedWithClient` default false. Existing
  `Client.userId` link preserved.
- `POST /api/clients/:id/invite` (lawyer-only, scoped): 32-byte secure token
  returned once, hash-only storage, 7-day expiry, older unused invites
  revoked in the same transaction, `409 CLIENT_ALREADY_LINKED`, email
  required. Tokens never logged.
- `POST /api/auth/accept-invite` (public, strict 10/15min limiter): atomic
  claim inside the creating transaction (find → conditional mark-used →
  create CLIENT user from the Client record's name/email → link
  `Client.userId`); invalid/expired/used/tampered all return the same
  generic `400 INVALID_INVITE`; replay + concurrent acceptance lose safely.
- **Public registration now creates LAWYER accounts only** (was CLIENT);
  CLIENT portal accounts exist only via invitation. Auth unit/integration
  tests updated accordingly (DB-created CLIENT still used for the
  lawyer-route denial test).
- `PATCH /api/cases/:caseId/documents/:documentId/sharing` (lawyer-only,
  case-ownership enforced, returns only id+flag).
- Portal APIs (`requireAuth` + `requireRole("CLIENT")`, every query scoped
  by linked Client + lawyer): case list/detail (basic fields only),
  SCHEDULED hearings (date/court/purpose — never notes), shared documents
  list, and shared-document download signing. Unshared/other-client/
  missing all uniform 404. No AI summaries, extracted text, chat,
  timeline internals, or missing-document flags are reachable.

Verification: invite/accept/portal/sharing unit tests PASS; real-DB
integration PASS (two lawyers × two clients, upload→share→portal download
byte-identical, concurrent acceptance exactly one winner, expiry/tamper/
revocation/replay, role restrictions both directions); ordinary suite
**347/347**; full integration **62/62** (one transient Neon
unreachability window ~00:27–00:36Z during development, recovered and
rerun clean); Prisma validate/generate PASS. Backend restarted on :5000.

## Phase 6.2 — Client Portal UI (2026-12-14)

**Status: IMPLEMENTED + BROWSER-VERIFIED.**

- Lawyer side: "Portal access" panel on ClientProfile (status
  invited/active derived from the backend `portalActive` flag, one-time
  invitation link with copy button + expiry, regenerate revokes prior
  links, already-linked 409 handled) and a per-document
  Share/Unshare toggle in DocumentsSection with explicit client-access
  wording (`sharedWithClient` added to document list/intelligence selects).
- Public `/accept-invite` page: token from URL, password + confirmation
  with client validation mirroring server rules, generic invalid-link
  errors, establishes CLIENT session and redirects to `/portal`.
- Restricted portal (`PortalLayout`, no lawyer navigation): My Cases list,
  case detail with scheduled hearings and shared documents + downloads,
  loading/empty/error/404 states, sign-out. Role-aware routing:
  CLIENT root → `/portal`, lawyer URLs redirect clients away, lawyers are
  redirected from `/portal` to `/`; backend authorization remains the
  enforcement point (403/404 verified in tests).
- Public registration UI copy updated to lawyer accounts.

Verification: client lint + production build PASS; ordinary suite
**347/347**; integration **62/62**; live browser E2E (Playwright against
local dev servers + dev DB) PASS — lawyer invite created with link+expiry,
document shared from the case page, invitation accepted into the portal,
demo case visible, shared PDF actually downloaded, client redirected away
from lawyer URLs, sharing revoked and document gone from the portal.
Browser-created portal user/invites were cleaned up afterwards; the
recovered Property-Management document remains unshared. Backend :5000 and
frontend :5173 running.

## Phase 5.4 — Case Report + Phase 5 Completion (2026-12-14)

**Status: IMPLEMENTED + VERIFIED. Phase 5 complete (local/dev).**

- `GET /api/cases/:caseId/report`: computed from persisted data only —
  case + client (user-entered), important dates (document-origin labelled
  "Extracted, verify"; AI dates labelled AI), documents with
  processing/indexing status, safe error codes, AI summaries and extracted
  fields, hearings (upcoming flagged), the shared timeline builder,
  potentially-missing expectations, and recent chat history. No lawyerId
  or raw provider/DB error text is exposed (test-asserted).
- Report page at `/cases/:id/report` (linked from CaseProfile header):
  printable layout, generation timestamp + case identification, provenance
  badges per section, print stylesheet hiding sidebar/controls with
  page-break rules; browser print-to-PDF, no PDF dependency.
- Timeline construction extracted to shared `server/src/caseTimeline.js`
  used by both timeline endpoint and report.

Verification: report unit + real-DB integration tests PASS (sections,
origins, no-leakage, cross-lawyer 404); ordinary suite **329/329**;
integration **56/56**; client lint/build PASS; Prisma validate PASS
(plain generate blocked by the running watch server's DLL lock — client
already current for the final schema); real-browser checks (Playwright,
local dev servers) PASS at desktop and 390px mobile (0px overflow),
including print-media emulation confirming sidebar/print-button hidden.
Phase 5 definition of done met locally; production deployment pending.

## Phase 5.3 — Dashboard + Potentially Missing Documents (2026-12-13)

**Status: IMPLEMENTED + VERIFIED on dev DB.**

- `GET /api/dashboard`: one lawyer-scoped aggregate (counts incl.
  active/completed cases, upcoming hearings, recent cases/documents,
  recent AI activity from real ChatMessage history, potentially-missing
  summaries). Dashboard page now loads from this single endpoint instead
  of fanning out four list/search calls.
- Deterministic missing-document expectations
  (`server/src/missingDocuments.js`): categories classified by Phase 3
  `documentType` label → filename keywords → image mime; expectations by
  case-type rules (configurable maps, default agreement+court_filing).
  Wording everywhere: "Potentially missing document based on configured
  expectations." — an organizational aid, never a legal claim; no AI.
- `MissingDocumentDismissal` model + migration
  `20261220120000_add_missing_document_dismissals` (applied to dev; 9
  migrations up to date): `GET /missing-documents`,
  `POST/DELETE .../:category/dismiss` (idempotent acknowledge/undo).
  Computed fresh per request, so add/remove/reprocess recalculates.
- UI: dashboard sections (upcoming hearings, recent AI activity, recent
  documents, potentially-missing panel) + `MissingDocumentsSection` on
  CaseProfile with present/missing/dismissed states; refreshes when
  documents change.

Verification: expectations/classification unit tests, dashboard +
missing-documents route tests, and real-DB integration (counts/scoping,
dismiss→undismiss lifecycle, recalculation on add/remove, cross-lawyer
404s) PASS; ordinary suite **326/326**; integration **54/54** on clean
rerun (first full run had 2 transient suite-level failures with 11
skipped — Neon/worker flake class already noted in the integration
config; targeted reruns and the clean full rerun pass);
client lint/build PASS. Backend restarted on :5000 (dashboard route
live, unauthenticated → 401), frontend serving on :5173.

## Phase 5.1 — Hearings Backend (2026-12-13)

**Status: IMPLEMENTED + VERIFIED on dev DB. UI not started.**

- `Hearing` model + migration `20261219120000_add_hearings` (applied to dev;
  8 migrations up to date): `hearingDate`, optional `court`/`purpose`/`notes`,
  `HearingStatus` enum default `SCHEDULED`, indexes `(lawyerId, hearingDate)`
  and `(caseId, hearingDate)`, Restrict FKs to Case and User.
- `POST/GET /api/cases/:caseId/hearings`, `PATCH/DELETE .../:hearingId`:
  lawyer-only, token-derived `lawyerId`, case-ownership 404s, hearing reads/
  writes scoped by id+caseId+lawyerId, `status` + `when=upcoming|past`
  filters, date-ascending sort, Zod validation (ISO date/datetime, purpose/
  court ≤200, notes ≤2000; past dates allowed).
- Case deletion with hearings returns `409 CASE_HAS_HEARINGS` (pre-delete
  scoped count; hearings are never cascade-deleted).

Verification: hearings unit tests + updated case-delete tests PASS;
hearings integration (CRUD, filters, isolation, delete restriction) PASS;
ordinary suite **304/304**, full integration **47/47**. Client untouched in
this task (lint/build NOT RUN).

## Phase 5.2 — Hearings UI + Case Timeline (2026-12-13)

**Status: IMPLEMENTED + VERIFIED.**

- Hearings UI in CaseProfile (`HearingsSection`): upcoming/past lists,
  add/edit forms (datetime-local ↔ ISO-with-timezone conversion, stored UTC,
  displayed local), status select, delete via shared `ConfirmDialog`,
  loading/empty/success/error states, list refresh + timeline refresh after
  every mutation.
- `GET /api/cases/:caseId/timeline`: computed events (case created,
  document uploads, hearings, Phase 3 extracted dates) with
  type/date/title/origin/target; extracted dates labelled
  "Extracted, verify"; chronological; no lawyerId/internal fields.
  Aggregation extracted to shared `server/src/caseIntelligence.js`
  (route behavior unchanged, existing tests pass).
- Timeline UI (`TimelineSection`): vertical timeline with per-type icons,
  origin badges, upcoming-hearing highlighting (server-computed `upcoming`
  flag), navigation to documents (existing `openDocument` mechanism) and
  hearings (`#hearing-<id>` anchors), loading/empty/error states, responsive
  down to 390px via existing breakpoints (CSS-level; no browser harness in repo).

Verification: timeline unit tests PASS (ordering, origins, targets,
no-lawyerId leakage, empty case, isolation); timeline integration PASS
(real DB: all four event sources, hearing appears after creation,
cross-lawyer 404); ordinary suite **309/309**; full integration **50/50**;
client lint + production build PASS; backend restarted on :5000 (timeline
route live, unauthenticated → 401), frontend serving on :5173.

## Phase 4.5–4.8 — RAG, Ask UI, Semantic Search, Evaluation (2026-12-13)

**Status: COMPLETE (definition of done met locally/dev; production pending).**

- **4.2 live spike executed** with the configured dev key: PASS (768-dim,
  norms 0.58→1.0, relevant distances 0.18/0.21, table dropped).
- **4.5:** `ChatMessage` model + migration `20261218120000_add_chat_messages`
  (applied to dev; 7 migrations up to date). `POST /api/cases/:caseId/ask` +
  `GET /api/cases/:caseId/ask/history`: strict ownership (uniform 404s),
  top-6 case-scoped retrieval over INDEXED documents, threshold tuned by
  evaluation (below), 409 `NO_INDEXED_DOCUMENTS`, fixed not-found answer
  without generation when nothing passes, untrusted-evidence prompt,
  Zod-validated answers/citations with retrieved-set subset enforcement,
  graceful insufficient-evidence path, no question/answer logging.
- **4.6:** `AskCasePanel` in CaseProfile — history, cited sources linking to
  documents (same `openDocument` mechanism as case intelligence), loading/
  error/empty/no-indexed states, responsive styles reusing existing classes.
- **4.7:** `GET /api/documents/semantic-search` (lawyer-scoped, INDEXED-only,
  paginated, similarity scored) integrated as a Semantic mode in the
  document search page with case/document navigation. No cross-case Q&A.
- **4.8:** `server/scripts/evaluate-rag.js` + `docs/phase-4-evaluation.md`.
  Final live run: retrieval hit 1.000, top-1 1.000, citation accuracy 1.000,
  grounding 1.000, provider errors 0; retrieval-level not-found 0.667 with
  the third case handled gracefully at generation. Threshold lowered
  0.45 → **0.40** on this evidence. Two live provider bugs found/fixed:
  `GeminiProvider` message-shape normalization and retired default model
  `gemini-2.5-flash` → `gemini-3.5-flash-lite`.

Verification: ordinary **279/279** (27 files), integration **38/38** (7 files,
incl. live-HTTP-shaped RAG tests with fake providers against the real dev DB),
client lint/build PASS, Prisma validate PASS (plain `generate` blocked by the
DLL lock of the running `node --watch` dev server on :5000; client was already
generated for the final schema earlier in the session), live HTTP E2E with real
Gemini (index → ask cited answer → semantic search → cross-lawyer 404/no-leak)
PASS, synthetic evaluation PASS as above. Backend running on :5000
(`node --watch`, hot-reloaded), frontend on :5173.

## Phase 4.4 — Chunking + Document Indexing Pipeline (2026-12-13)

**Status: IMPLEMENTED + VERIFIED locally (mocked embeddings). Live Gemini path BLOCKED — empty API key.**

- `server/src/chunking.js`: deterministic `chunkText` (~1000 chars, 150 overlap,
  sentence/paragraph-aware packing, hard-split only for oversized units, exact
  substrings, `page: null` because extraction strips PDF page markers).
- `server/src/ai/embeddings.js`: `gemini-embedding-001` @768,
  `RETRIEVAL_DOCUMENT`, batches of 20, L2 normalization + dimension/finite
  validation, single bounded retry layer (3 attempts, exponential backoff+jitter,
  SDK internal retries disabled), 30s abort timeouts, safe typed errors
  (`EMBEDDING_NOT_CONFIGURED` 503 / `EMBEDDING_RATE_LIMITED` 503 /
  `EMBEDDING_TIMEOUT` 504 / `EMBEDDING_PROVIDER_ERROR` 502 /
  `EMBEDDING_VALIDATION_ERROR` 502) with no provider text leaked.
- `server/src/indexing.js`: atomic claim (`NOT_INDEXED|FAILED|INDEXED → INDEXING`
  via one conditional `updateMany`; loser gets `INDEXING_IN_PROGRESS` 409),
  chunks+embeddings generated **before** replacement, single transaction
  (delete old chunks → parameterized `::vector` inserts → `INDEXED`+`indexedAt`),
  failures persist `FAILED` + safe `indexError {code,message}` and never leave
  partial replacements (retained prior chunks on failed re-index mean retrieval
  in 4.5 must filter to documents with `indexStatus = INDEXED`).
  Unconfigured provider never claims (document stays `NOT_INDEXED`).
- `POST /api/cases/:caseId/documents/:documentId/index` (lawyer-only, explicit
  case+document ownership → uniform 404s, `processingRateLimiter`, synchronous
  indexing returning `{documentId, indexStatus, chunkCount, indexedAt}`).
- Auto-indexing integrated into `processDocument` after successful extraction,
  gated on provider configuration; indexing failures never fail extraction.
- Migration `20261217120000_add_document_chunks` applied to the **dev** DB
  (6 migrations up to date). Plain `prisma generate` initially failed EPERM
  (engine DLL locked by the stale port-5000 dev server, which was stopped);
  generate then passed. An earlier `--no-engine` generate had produced a
  driver-adapter-flavored client (`prisma://` URL error in integration tests) —
  fixed by regenerating normally; use plain `prisma generate` once no server
  holds the DLL.

Verification (local): ordinary suite **254/254** (24 files; +41 new tests);
full integration suite **32/32** (6 files incl. new chunk-schema + indexing
tests with fake embeddings against the real dev DB, HTTP ownership/concurrent/
cascade/re-index cases); client lint PASS; client build PASS; backend booted
(`GET /health`, `/ready` OK; unauthenticated `POST /index` → 401), frontend
served on :5174 during checks. **Live Gemini embedding calls NOT RUN** — key empty.

## Phase 4.3 — Vector Schema + Migration (local only, 2026-12-13)

**Status: IMPLEMENTED LOCALLY — no migration executed, no extension/table created anywhere.**

- `DocumentIndexStatus` enum (`NOT_INDEXED`, `INDEXING`, `INDEXED`, `FAILED`) and
  `Document.indexStatus` (default `NOT_INDEXED`), `indexedAt`, `indexError Json?`
  (same safe `{code, message}` shape convention as `Document.error`).
- `DocumentChunk`: UUID id, `documentId`, denormalized `caseId`/`lawyerId` (plain
  indexed columns, no FKs by decision), `chunkIndex`, `content`, nullable `page`,
  `embedding Unsupported("vector(768)")`, `embeddingModel`, `createdAt`;
  `@@unique([documentId, chunkIndex])`, `@@index([lawyerId, caseId])`,
  `@@index([documentId])`, FK to `Document` with `ON DELETE CASCADE`.
- Handwritten migration `20261217120000_add_document_chunks` (sorts after the 4.1
  forward migration): `CREATE EXTENSION IF NOT EXISTS vector`, enum, Document
  columns, table, indexes, cascade FK. No ANN index by decision. Historical
  migrations untouched. Offline `prisma migrate diff --from-empty` output was
  compared against the handwritten SQL — names/types/constraints match exactly
  (the diff does not emit `CREATE EXTENSION`, added manually).
- `server/src/documentChunks.integration.test.js`: defaults, extension presence,
  vector round-trip/dims via parameterized raw SQL, unique constraint, lawyer/case
  scoping, enum rejection, cascade delete. **NOT RUN** (needs the migration applied).
- `docs/deployment.md` Step 3 updated: fresh-DB baseline now needs
  `CREATE EXTENSION IF NOT EXISTS vector` before applying (baseline SQL contains
  `vector(768)` columns) plus the new `resolve --applied` line.
- Vector operations remain raw-SQL-only by design (spike pattern); no routes changed.

Verification (local): `prisma validate` PASS; `prisma generate` PASS with
`--no-engine` (plain generate blocked by a Windows DLL lock from the pre-existing
dev server on port 5000 — environment issue, not a schema issue); offline diff
compared PASS; ordinary mocked suite + syntax checks reported in the task summary.
Integration tests NOT RUN; migration NOT applied to any database.

## Phase 4.2 — Gemini + pgvector Spike (script only, 2026-12-13)

`server/scripts/spike-embeddings.js` implemented and safety-verified locally
(dry-run default, missing-key skip, no API/DB access without `--apply` +
configured key). Model: `gemini-embedding-001`, `outputDimensionality 768`,
manual L2 normalization, `RETRIEVAL_DOCUMENT`/`RETRIEVAL_QUERY`, parameterized
pgvector inserts + cosine `<=>` ranking over six synthetic sentences in a
script-owned table dropped in `finally`. Live execution NOT RUN — awaiting
explicit authorization (needs non-empty `GEMINI_API_KEY`).

## Phase 4.1 — First Deployment Checkpoint (local readiness, 2026-12-13)

**Status: IMPLEMENTED LOCALLY — awaiting manual deployment per `docs/deployment.md`.**

Locked decisions: Render Free backend; CORS restricted to the Vercel
production origin only; `GEMINI_API_KEY` left unset in production (summaries
return 503 `NOT_CONFIGURED`); default Render/Vercel domains, no custom domain;
existing Neon PostgreSQL + Neon S3-compatible storage (Cloudinary unused).

Delivered locally:

- `GET /health` (liveness, no DB) and `GET /ready` (DB readiness, 503 standard
  error shape on failure) in `server/src/app.js`; `trust proxy = 1` for correct
  client IPs behind Render; graceful SIGTERM/SIGINT shutdown with Prisma
  disconnect in `server/src/server.js`; `start` script, `engines`, Node 22
  `.nvmrc` pins, sane `postinstall` (`prisma generate`).
- `client/vercel.json`: SPA rewrite to `/index.html` plus security headers
  (CSP, `nosniff`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`).
- `render.yaml` Blueprint for the Free web service (secrets `sync: false`).
- Migration safety: verified read-only that all 4 pre-existing migrations are
  applied in dev with on-disk checksums matching — none were edited. Forward-only
  fix: status indexes declared in `schema.prisma` + new idempotent migration
  `20261216120000_ensure_document_status_indexes`; fresh databases are
  provisioned via baseline + `migrate resolve --applied` (see runbook Step 3)
  because timestamp-order replay fails at `20261211192942` (drops indexes
  before `20261215143000` creates them; in dev they ran create-then-drop).
  The new migration was applied to the **development** database only.
- `docs/deployment.md`: exact manual steps, env-var names, storage CORS spec,
  demo-only seeding, smoke tests, rollback. `.env.example` files annotated.

Verification (local): server tests 213/213 (20 files, incl. 4 new health
tests); client build PASS; client lint PASS; Prisma `validate` PASS; offline
baseline diff includes both status indexes; local boot smoke on port 5055:
`/health` and `/ready` OK against dev DB (port 5000 was held by a pre-existing
dev server and left untouched). Fresh-database replay NOT RUN (no local
Postgres/Docker available; creating cloud scratch resources is out of scope —
baseline generation was validated offline instead).

## Phase index

| Phase | File | Status |
|---|---|---|
| 0 Setup and agreement | `phase-0-setup.md` | Existing status to confirm |
| 1 Walking skeleton | `phase-1-skeleton.md` | Complete |
| 2 Clients and cases | `phase-2-clients-cases.md` | Complete (2026-12-12; uncommitted) |
| 3 Document upload and processing | `phase-3-documents.md` | Complete (uncommitted; real Gemini blocked by empty key) |
| 4 RAG assistant | `phase-4-rag.md` | Not started |
| 5 Hearings, timeline, dashboard | `phase-5-hearings-timeline.md` | Not started |
| 6 Client portal and reports | `phase-6-portal-reports.md` | Not started |
| 7 Semantic search, missing docs | `phase-7-search-missing.md` | Not started |
| 8 Hardening and viva prep | `phase-8-hardening.md` | Not started |

## Phase 3 — Document Intelligence

**Status: COMPLETE — implementation and verification (2026-12-12).**
Authoritative detail, evidence, and limitations:
[`phase-3-documents.md`](phase-3-documents.md).

### Delivered features

- Document processing status (`PENDING → PROCESSING → COMPLETED/FAILED`) with
  persisted errors, retry, processed/failed timestamps, and failure counts.
- PDF (text layer) and TXT extraction. Scanned PDFs fail with an explicit
  OCR-required message; OCR is not implemented (scope decision). DOC/DOCX/images
  are stored but processing reports `UNSUPPORTED_FORMAT`.
- Heuristic structured extraction (document type, dates, parties, case numbers,
  amounts, obligations) with source excerpts, confidence, dedupe, and Zod
  validation.
- Server-side Gemini summaries with an untrusted-data prompt, JSON output,
  Zod validation, timeout handling, persistence, and no empty/invalid summary
  persistence.
- Document intelligence panel: status, failure/retry, extracted text,
  structured fields, summary labels/origins, download, delete confirmation.
- Case intelligence: counts, chronological timeline, important dates, source-
  linked key facts, provenance (`document` vs `ai`), and conflict flags marked
  for human review.
- Document search in the backend and frontend: filename/extracted text/AI
  summary, case/status/type filters, pagination, excerpts, loading/empty/error/
  retry states, and `/documents` navigation.
- Env-gated integration lawyer fixtures in the approved seed
  (`SEED_INTEGRATION_LAWYERS=true`), using `SEED_LAWYER_PASSWORD` and no default
  credential.
- Security hardening: magic-byte validation, invalid-upload cleanup,
  idempotent deletes, atomic processing claim, per-bucket rate limits, and a
  dry-run-first orphaned-upload sweeper.

### Final verification (2026-12-12)

| Check | Result |
|---|---|
| Ordinary Vitest suite | **209/209 tests, 19 files** |
| Real-database/real-storage integration suite | **19/19 tests, 4 files** |
| Client production build | PASS |
| Client lint | PASS (0 errors, 2 warnings) |
| Browser E2E (Chromium headless, `http://localhost:5173`) | **15/15 steps** |
| Mobile layout (390×844, search and case pages) | PASS; 0 px horizontal overflow |
| Cross-lawyer isolation (case, document intelligence, search) | PASS |
| Fake PDF (HTML bytes declared as PDF) | Rejected `400 UPLOAD_MISMATCH`; object deleted |
| Orphan sweeper dry run | PASS; 0 objects under `cases/` |
| Database after verification | 3 lawyers, 1 demo client, 1 demo case, 0 documents |

### Gemini verification status

`GEMINI_API_KEY` is present in `server/.env` but empty. The live summary route
correctly returns `503 NOT_CONFIGURED`, the UI shows an explicit error, and no
summary is fabricated or persisted. Unit tests cover the provider contract,
schema validation, persistence, and error mapping. The real Gemini success path
therefore remains **unverified until a non-empty key is supplied**; this is an
external credential limitation, not an implementation gap.

### API additions

All routes require a lawyer JWT and enforce case ownership; another lawyer's
identifiers return 404 `NOT_FOUND`.

- `POST /api/cases/:caseId/documents/:documentId/process`
- `GET /api/cases/:caseId/documents/:documentId/extraction-status`
- `POST /api/cases/:caseId/documents/:documentId/intelligence/retry`
- `GET /api/cases/:caseId/documents/:documentId/intelligence`
- `POST|GET /api/cases/:caseId/documents/:documentId/summaries`
- `GET /api/cases/:caseId/documents/:documentId/structured-extraction`
- `GET /api/cases/:caseId/intelligence`
- `GET /api/documents/search`

Phase 2 endpoints remain unchanged except for the hardening below.

### Security summary

- Ownership enforcement on every new endpoint; isolation verified live.
- Extension/MIME/size allowlist plus magic-byte checks before registration;
  mismatched objects are deleted.
- Private storage, opaque keys, short-lived signed URLs, attachment disposition.
- Parameterized search SQL; Zod-validated filters.
- Separate rate-limit buckets for auth, upload signing, completion, processing,
  AI summaries, and search.
- Helmet, `Cache-Control: no-store`, configured CORS origin, standard error
  schema, generic 500s with no stack traces.
- No credentials or document text logged; no API key in the client bundle.

### Known limitations

- Real Gemini generation is unverified because the key is empty.
- No OCR for scanned PDFs.
- DOC/DOCX extraction is not implemented (stored but `UNSUPPORTED_FORMAT`).
- Structured extraction is heuristic, not AI-assisted.
- Search is keyword-only (`ILIKE`); no vector database or semantic search, and
  no trigram index yet.
- Rate limits are in-memory and IP-based; configure `trust proxy` and a shared
  store behind a reverse proxy.
- JWT is stored in `sessionStorage`; add a production CSP/static-host headers.
- Orphan cleanup is a manual script, not a scheduled lifecycle policy.
- Browser E2E used a temporary Python Playwright script outside the repo; no
  frontend test framework or dependency was added.
- Integration fixtures persist by design for the opt-in suite (dev-only).

### Historical milestone log

- Task 3.1 (2026-12-12): extraction, AI provider, and additive processing schema.
- Task 3.2 (2026-12-12): document/case intelligence UI and search UI.
- Task 3.3 (2026-12-12): structured extraction, parser fix, integration fixtures,
  frontend rebuild, and security hardening.
- Phase 3 completion (2026-12-12): 209/209 ordinary tests, 19/19 integration
  tests, build/lint pass, 15-step browser E2E pass, isolation verified, and
  Gemini explicitly blocked by an empty key.

### Confirmed decisions (user-approved)
1. Lawyer-only authentication and authorization throughout
2. Additive Prisma migrations only; no drops or resets
3. Seed password fail-fast (min 8 chars); no default passwords
4. CORS allows only configured client origin (`CLIENT_URL=http://localhost:5173`)
5. No `npm audit fix --force`; safe non-breaking patches only
6. No production database modifications
7. No Phase 4 work started

### Rules (preserved from Phase 2)
1. Work in manageable milestones
2. Preserve all existing uncommitted work and demo database records
3. Use additive database changes
4. Never reset or drop the database
5. Do not modify production
6. Do not introduce unnecessary infrastructure
7. Do not start Phase 4
8. If a provider times out, inspect the current state before retrying
9. Continue implementing safe independent work if one external service is unavailable
10. Do not commit, push, reset, stash, or discard work without explicit approval
