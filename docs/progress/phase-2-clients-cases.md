# Phase 2 — Clients and Cases

Source: TrailDeck Project Baseline (client management, case management,
Lawyer/Client roles, confidential-data protection). Backend first (mocked-Prisma
Vitest + Supertest, same pattern as Phase 1 Auth API), UI slice per area after.
One task, one branch, one review at a time. Document upload/storage was added as
the Phase 2 completion dependency; document processing/RAG is Phase 3 and was
not started.

Standing rules (every task): lawyer id from the verified token only; single-record
reads/writes filter by record id AND lawyerId in the same query; another lawyer's
record returns 404 (not 403); all failures use
`{ "error": { "code", "message", "details": [] } }`; no dependency changes
without approval; no `.env` values in logs; no Neon migration beyond what the
task approves.

## Phase 2 completion status — COMPLETE (2026-12-12)

All gates passed against the user-confirmed Neon development database and private
bucket. No Phase 3 processing/RAG work was started.

| Gate | Actual result |
|---|---|
| Migrations | Both migrations applied and verified: `20261012200706_init_core_models`, `20261211220000_add_documents`; `_prisma_migrations` shows both finished, not rolled back; `prisma migrate status` reports up to date. |
| Real schema | `User`, `Client`, `Case`, `Document`, enums, indexes, and restrictive FKs exist in the confirmed development schema. |
| Neon Storage | 15/15 checks: upload, HEAD metadata, signed download byte match, unsigned read 403, tampered signature 403, expired URL 403, delete, post-delete HEAD `UPLOAD_NOT_FOUND`, zero leftovers. |
| Real DB integration | 4 files, 19/19 tests passed. Auth, client, case, and document suites use the real database; cross-lawyer access is denied; restrictive deletes return 409; fixtures self-clean. |
| Browser E2E | 17/17 UI steps passed on `http://localhost:5173` (the configured CORS origin), including upload/download byte matching and the 409 case-delete safeguard. No unexpected HTTP, console, page, or non-benign network failures. |
| Ordinary backend suite | 7 files, 124/124 passed; integration files remain excluded by default. |
| Frontend | `npm run build` passed; `npm run lint` (oxlint) passed. |
| Security review | Completed; safe corrections applied (see below). |
| Dependency audit | Client: 0 vulnerabilities. Server: safe non-breaking patches applied; 6 remaining advisories are in the Prisma CLI/config chain and nodemon/minimatch. Four remain visible to `npm audit --omit=dev` through Prisma's optional peer, but no application runtime code imports the flagged packages; clearing them requires a breaking major/downgrade. |
| Cleanup | Final dev database and bucket are back to the demo seed only; no E2E accounts, cases, documents, or storage objects remain. |

All changes remain uncommitted. No commit, push, reset, stash, or discard was
performed.

## Task 2.1 (backend): lawyer client management — DONE (uncommitted)
- [x] Lawyer-only CRUD on own clients: create (name/email/phone), edit, view
      profile with case history (relation include), list with search + filter
      + pagination.
- [x] Isolation: every query scoped by token lawyerId; cross-lawyer access 404s.
- [x] Tests incl. two-lawyer isolation asserting mocked Prisma `where` args, plus
      real-database cross-lawyer coverage.
- [x] Result log / Notes entries.

Acceptance: endpoints under the existing API prefix; Zod validation (400
VALIDATION_ERROR); safe field selection (no hashes — clients carry none);
vitest suite green; `git diff --check` clean; lockfile unchanged by this task.

## Task 2.2 (UI): clients pages — DONE, browser verification PASS
- [x] List/search/filter, profile + case history, create/edit forms calling 2.1.
      Real-browser verification passed on 2026-12-12, including edit persistence,
      validation errors, search, and deletion safeguards.
- [x] Result log / Notes entries.

### Task 2.2 prerequisite: frontend authentication foundation — DONE
- [x] `client/src/api.js`: shared API helper (`VITE_API_URL`, `ApiError`, Bearer attach, single `fetch`, centralized 401 hook).
- [x] `client/src/auth.jsx`: `sessionStorage` token (`traildeck.token`), `AuthProvider`/`useAuth`, `LoginPage`, `ProtectedRoute`, logout, safe internal `next` redirects.
- [x] `client/src/App.jsx`: routing + temporary authenticated home placeholder.
- [x] `client/src/index.css`: TrailDeck editorial design tokens, responsive layout, focus states, subtle transitions, reduced-motion.
- [x] `client/index.html`: document title → TrailDeck.
- [x] Verification: build, lint, `git diff --check`, manifest/lockfile unchanged, single-`fetch` scan.

#### Prerequisite result log (branch `feat/clients-ui`)
- `npm run build` (from `client/`) — PASS: 26 modules transformed, built in 426ms, no errors.
- `npm run lint` (`oxlint`, from `client/`) — PASS: exit 0, no output. Two `react/only-export-components` fast-refresh warnings on the context module were silenced with scoped `// eslint-disable-next-line react/only-export-components`; oxlint honors them.
- `git diff --check` — PASS: clean.
- `git diff --quiet -- client/package.json client/package-lock.json` — exit 0 (manifests unchanged); `git diff --quiet -- server/` — exit 0 (no backend changes).
- Scan for hardcoded URLs/secrets and `fetch(` — only `client/src/api.js` (the single helper) contains `fetch`; no `localhost` or `http(s)` URLs in `client/src`.
- Frontend tests — NOT RUN (no test framework installed; none added).
- Removed `client/src/App.css` (starter-only styles, no longer referenced).

#### Prerequisite notes
- Auth storage: `sessionStorage` key `traildeck.token` (plus `traildeck.user` for display), chosen over `localStorage` for tab-scoped lifetime; both are equally exposed to XSS, the difference is persistence.
- 401 handling is centralized in `auth.jsx`: clears the session once and only when the failed request's `tokenUsed` equals the currently stored token, so a stale failed request cannot clear a newer session; redirect is declarative via `ProtectedRoute`, so it cannot repeat.
- Post-login `next` is validated by `safeInternalPath` (rejects absolute URLs, protocol-relative `//`, schemes, backslashes).
- Lawyer-only screens are wrapped in `LawyerRoute`; a CLIENT account is redirected to the home screen. The API remains authoritative and returns 403 for lawyer-only endpoints.
- No commit or push performed.

## Task 2.3 (backend): case management — DONE, real DB verification PASS
- [x] Lawyer-only CRUD on own cases: create (title/caseNumber/court/type/
      opposingParty/status), edit, view, list with search + filter + pagination.
- [x] Create verifies body `clientId` belongs to the same lawyer, else 404
      (untrusted input, never trusted directly).
- [x] Duplicate caseNumber per lawyer → 409 via composite-unique violation.
- [x] Status limited to OPEN/IN_PROGRESS/CLOSED (schema enum).
- [x] Delete behavior: Restrict FKs mean deleting a client/case with dependents
      fails at the DB — surface as 409, never cascade, never 500 leak.
- [x] Tests incl. two-lawyer isolation asserting mocked Prisma `where` args and
      real-database cross-lawyer/restrict checks.
- [x] Result log / Notes entries.

## Task 2.4 (UI): cases pages — DONE, browser verification PASS
- [x] List/search/filter, detail with client link + history, create/edit forms.
      Real-browser verification passed on 2026-12-12, including validation,
      client association, status display, and guarded deletion.
- [x] Result log / Notes entries.

### Document storage follow-up — DONE (Phase 2 completion)
- [x] Additive `Document` model/migration and private S3-compatible Neon Storage.
- [x] Metadata allowlist: PDF, DOC, DOCX, JPG/JPEG, PNG; extension/MIME must match; size 1 byte–10 MB.
- [x] Short-lived presigned PUT/GET URLs (300 seconds), signed 10-minute completion token, HEAD verification of exact size and content type.
- [x] Lawyer-only case-scoped list/upload/download/delete; cross-lawyer case/document access returns 404.
- [x] Storage object deleted before metadata; if storage deletion fails, metadata is preserved for a safe retry.
- [x] Browser upload/download/delete and case-delete 409 verified end to end.
- [x] 15/15 real storage checks and 19/19 real integration tests passed.

## Result log

### Historical milestone log
- Task 2.1 (2026-10-13, branch `feat/clients-api`): baseline `npm test` before changes — 1 file, 29 passed.
- Task 2.1: `npx --no-install vitest run src/routes/clients.test.js src/roles.test.js` — 2 files, 32 passed.
- Task 2.1: `npm test` (full suite) — 3 files, 61 passed (29 baseline + 32 new).
- Task 2.1: `node --check` on changed source/routes/tests — all exit 0.
- Task 2.1: local `prisma validate` — schema valid.
- Task 2.1: `git diff --check` — clean; manifests/lockfile/migrations unchanged for that task.
- Task 2.1: secret scan of diff and new sources — no hits (only the fake test secret in test files).
- Registration + client UI (2026-12-11): `npm run build` — PASS; `npm run lint` — PASS; `npm test` — 61/61 at that milestone.
- Case backend (2026-12-11): focused case tests — 28/28; full `npm test` — 89/89; `node --check` — all exit 0.
- Case UI (2026-12-11): `npm run build` — PASS; `npm run lint` — PASS; full `npm test` — 89/89.
- Integration scaffolding (2026-12-11): real-DB helper/tests/config syntax checks passed; default suite excluded integration files.
- Document storage follow-up (2026-12-11): focused storage/document/case tests — 57/57; full ordinary suite — 118/118; frontend build/lint — PASS.
- P0 recovery (2026-12-11): repeated `migrate status` initially failed with P1000; no writes were attempted at that time.
- Security correction (2026-12-11): `requireRole` re-checks the current database user/role; rate limiting added to register/login and upload-URL generation; ordinary suite 122/122.
- 2026-12-11 audit snapshot: 12 findings (4 moderate, 8 high, 0 critical). No upgrades applied at that time.

### Final verification (2026-12-12)
- Confirmed development database: `blue-salad-14859395` / branch `br-falling-leaf-b3y8d8wi` / database `neondb`; writes were explicitly authorized. No reset/drop/wipe was performed.
- `prisma migrate deploy` — PASS; both migrations applied.
- `prisma migrate status` — PASS: database schema up to date.
- Migration inspection — PASS: both rows finished, not rolled back; required tables, enums, indexes, and restrictive FKs present.
- Neon Storage smoke test — PASS, 15/15 checks; private bucket; unsigned/tampered/expired reads rejected with 403; zero leftover objects.
- Integration suite (`vitest.integration.config.js`) — PASS, 4 files / 19 tests. `fileParallelism: false` is required because concurrent Prisma/Neon workers crashed a Windows worker; the config now enforces sequential execution.
- Ordinary backend suite — PASS, 7 files / 124 tests.
- Frontend `npm run build` — PASS (40 modules; Vite 8.3.4).
- Frontend `npm run lint` (oxlint) — PASS, no findings.
- Browser E2E — PASS, 17/17 steps via locally installed Python Playwright 1.58.0; no npm dependency added. Origin `http://localhost:5173`; expected 401/409/404 responses only; no page errors; storage and API `net::ERR_ABORTED` events were confirmed benign navigation/body-read aborts.
- Seed fail-fast test — PASS: missing/short `SEED_LAWYER_PASSWORD` exits 1 before any write; normal `prisma db seed` still succeeds with the configured environment.
- Security headers — PASS: Helmet applied; `X-Powered-By` absent; `X-Content-Type-Options`, CSP, frame/referrer protections, and `Cache-Control: no-store` present; CORS still allows only the configured client origin.
- Cleanup — PASS: E2E users/clients/cases/documents removed; only the demo seed remains; 0 documents; 0 objects under `cases/` or `phase2-verification/`.

## Frozen API contract

### Clients (Task 2.1; verified against real DB)
Auth: all endpoints require `Authorization: Bearer <lawyer-JWT>` → `requireAuth`, then `requireRole("LAWYER")`. No token → 401 `UNAUTHENTICATED`; non-LAWYER role → 403 `FORBIDDEN`. `lawyerId` always comes from the token; body/query `lawyerId` is ignored.

- `POST /api/clients` — body `{ name, email?, phone? }` (unknown keys dropped). 201 `{ client }`. Errors: 400 `VALIDATION_ERROR`, 401, 403.
- `GET /api/clients` — query `page` (dflt 1), `pageSize` (dflt 20, max 100), `q` (search name/email/phone), `hasCases` (`true|false`), `sortBy` (`name|createdAt|updatedAt`, dflt `createdAt`), `order` (`asc|desc`, dflt `desc`). Out-of-range/non-integer pagination or disallowed sort → 400 `VALIDATION_ERROR`. 200 `{ data, page, pageSize, total, totalPages }` (rows: `id, name, email, phone, createdAt, updatedAt`; no `lawyerId`/`userId`, no cases).
- `GET /api/clients/:id` — UUID required (else 400). 200 `{ client }` with `cases` (`id, title, caseNumber, status, court, type, createdAt`, newest first, same-lawyer only). Missing/other-lawyer → 404 `NOT_FOUND`.
- `PATCH /api/clients/:id` — UUID required; body ≥1 of `name/email/phone` (else 400); `name` cannot be null; `email`/`phone: null` clears. Unknown keys dropped. 200 `{ client }`. Missing/other-lawyer → 404 `NOT_FOUND`.
- `DELETE /api/clients/:id` — UUID required. 204 empty. Missing/other-lawyer → 404 `NOT_FOUND`. Client with cases → 409 `CLIENT_HAS_CASES` (Restrict, never cascade).

Client fields returned: `id, name, email, phone, createdAt, updatedAt` (+ `cases` on profile only). All errors use `{ error: { code, message, details: [] } }`; unexpected faults → 500 `INTERNAL_ERROR` with no leak.

### Cases (Task 2.3; verified against real DB)
All endpoints require a lawyer JWT. `lawyerId` comes only from the token. Missing/other-lawyer records and unowned associated clients return 404 `NOT_FOUND`.

- `POST /api/cases` — body `{ title, caseNumber, clientId, court?, type?, opposingParty?, status? }`; validates client ownership. 201 `{ case }`; duplicate number → 409 `CASE_NUMBER_IN_USE`.
- `GET /api/cases` — query `page`, `pageSize`, `q`, `status`, `clientId`, `sortBy` (`caseNumber|status|createdAt`), `order`. 200 `{ data, page, pageSize, total, totalPages }`.
- `GET /api/cases/:id` — UUID required. 200 `{ case }` with safe associated client.
- `PATCH /api/cases/:id` — at least one editable field; validates any new client association. 200 `{ case }`; duplicate number → 409 `CASE_NUMBER_IN_USE`.
- `DELETE /api/cases/:id` — 204 empty; if documents exist → 409 `CASE_HAS_DOCUMENTS` (Restrict, never cascade).

Case responses include `id, title, caseNumber, court, type, opposingParty, status, clientId, createdAt, updatedAt` and safe client fields, never `lawyerId`. Validation failures use 400 `VALIDATION_ERROR`; unexpected failures use generic 500 `INTERNAL_ERROR`.

### Documents (Phase 2 follow-up; verified against real DB and storage)
All routes are under `/api/cases/:caseId/documents`, require a lawyer JWT, and first verify the case belongs to the token's lawyer; another lawyer's case returns 404 `NOT_FOUND`. `documentId` must be a UUID.

- `POST /upload-url` — body `{ originalName, mimeType, size }`; 200 `{ uploadUrl, uploadToken, expiresIn: 300 }`. 400 `VALIDATION_ERROR`; 429 `RATE_LIMITED`.
- `POST /complete` — body `{ uploadToken }`; HEAD-verifies exact size/content type; 201 `{ document }`; 400 `INVALID_UPLOAD_TOKEN`, `UPLOAD_NOT_FOUND`, or `UPLOAD_MISMATCH`; 409 `DOCUMENT_EXISTS`.
- `GET /` — 200 `{ data }` (newest first; no pagination).
- `GET /:documentId/download` — 200 `{ downloadUrl, expiresIn: 300 }`; 404 `NOT_FOUND`.
- `DELETE /:documentId` — 204 empty; storage object is deleted first, then metadata; 404 `NOT_FOUND`.

Allowed extensions/MIME types: `pdf`, `doc`, `docx`, `jpg`/`jpeg`, `png`, with matching MIME type; max 10 MB. Documents are private and downloaded with `Content-Disposition: attachment`.

## Security review (2026-12-12)

- Authentication/authorization: JWT verification is pinned to HS256; role checks re-query the current database user/role, blocking deleted or demoted users before token expiry. All lawyer routes use `requireAuth` + `requireRole("LAWYER")`.
- Isolation: every client/case read/write/delete is scoped by `lawyerId` in the same Prisma query; document routes first verify case ownership; cross-lawyer access returns 404 (or 403 for role denial). Integration tests cover both lawyers.
- Upload/download: private bucket; 300-second presigned URLs; exact-size and content-type HEAD verification; signed completion token bound to case/object/metadata; attachment disposition; no storage credentials in the browser.
- Deletion safeguards: restrictive FKs map to 409; storage object deletion precedes metadata deletion so storage failure preserves the retryable record; case/client deletion cannot cascade.
- Transport/API hardening: Helmet security headers; `X-Powered-By` removed; `Cache-Control: no-store`; exact-origin CORS (`CLIENT_URL`); JSON body limit (Express default); Zod validation with safe details; generic 500 responses; no secret logging.
- Rate limiting: 100 requests/15 minutes per IP for register/login and upload-URL generation; standard 429 error shape.
- Secrets/config: `server/.env` and `client/.env` are git-ignored; no tracked secret/credential/private-key patterns found; `.env.example` contains empty placeholders only; `JWT_SECRET` is required at startup; the seed now refuses to run without a non-default password of at least 8 characters.
- Client: token in `sessionStorage` (XSS-exposed but tab-scoped); centralized 401 clearing; safe internal redirects; React escapes rendered values; no `dangerouslySetInnerHTML`, `eval`, or `window.open`. CLIENT accounts are redirected from lawyer-only screens; the API remains authoritative.

### Dependency audit
- Client: `npm audit` — 0 vulnerabilities after non-breaking updates (`react-router-dom`/`react-router` 7.18.7, `set-cookie-parser` 2.7.3).
- Server: safe non-breaking patches applied — `body-parser` 2.4.0, `qs` 6.17.2, `ip-address` 10.7.7, `ws` 8.23.2, `zod` 4.6.7, `multer` 2.5.0, Prisma CLI 6.19.3, `effect` 3.21.0. No `npm audit fix --force` was used.
- Remaining server findings: 6 (2 moderate, 4 high), in the Prisma CLI/config chain and nodemon/minimatch. `npm audit --omit=dev` still reports 4 high because `@prisma/client` declares `prisma` as an optional peer, but no application runtime code imports `@prisma/config`, `effect`, or `deepmerge-ts`.
  - `@prisma/config` / `deepmerge-ts` / `effect` / `prisma` — cleared only by Prisma 7 (breaking); the vulnerable chain is the Prisma CLI/config used by the optional peer, not the `@prisma/client` query path.
  - `minimatch` / `nodemon` — cleared only by downgrading `nodemon` to 3.1.11 (breaking range change); file-watching tooling only.
- No non-breaking fix is available for the remaining findings. They are documented as tooling advisories; the application query path and Express routes do not import the flagged CLI/config packages.

## Known limitations / follow-ups (not Phase 2 blockers)

- Bucket CORS currently allows `AllowedOrigins: ["*"]`. Presigned URLs are bearer tokens, so CORS does not widen access, but production should restrict origins to the deployed client.
- The presigned PUT binds size but not content type in the signature. Completion HEAD-verifies the content type and rejects mismatches; an abandoned upload can leave an orphaned private object. Phase 3 added invalid-upload cleanup and a manual orphan sweeper (`server/scripts/cleanup-orphaned-uploads.js`); a scheduled lifecycle policy is still recommended.
- File contents are not magic-byte validated; the extension/MIME allowlist, private bucket, and attachment disposition are the current controls. Phase 3 added magic-byte validation (PDF, JPEG, PNG, DOC, DOCX, TXT).
- Rate limits are in-memory and IP-based. Behind a reverse proxy, configure `trust proxy` and a shared store; download-URL generation and completion are not separately rate-limited (upload-URL generation is). Phase 3 added separate completion, processing, AI-summary, and search buckets; the in-memory/shared-store limitation remains.
- The frontend token lives in `sessionStorage`; add a production CSP and static-host security headers before deployment.
- The demo seed password is dev-only and should be rotated before sharing the environment. The seed now fails fast if no password is configured.
- The integration suite expects two fixed lawyer fixtures (`integration-lawyer-a@traildeck.local`, `integration-lawyer-b@traildeck.local`). They are not auto-created and were removed in final cleanup; provision them through the approved seed mechanism before rerunning. Phase 3 added `SEED_INTEGRATION_LAWYERS=true` to the seed and the full suite passes 19/19.
- Browser E2E used a temporary Python Playwright script outside the repo; no frontend unit-test framework or npm dependency was added.
- Phase 3 document processing/RAG was not started at Phase 2 close; it was subsequently completed and is documented in `phase-3-documents.md`.

## Phase 3 follow-up (2026-12-12)

Phase 3 document intelligence is complete; see `phase-3-documents.md` for the
authoritative record and verification evidence. It resolves or narrows the
Phase 2 follow-ups above:

- Magic-byte validation now supplements the extension/MIME allowlist. A fake
  PDF (HTML bytes) is rejected as `UPLOAD_MISMATCH` and removed from storage.
- Completion, processing/retry, AI summaries, and search have separate rate
  limit buckets.
- Invalid uploads are cleaned up on completion mismatch, document deletion is
  idempotent when the object is already gone, and a dry-run orphan sweeper is
  available.
- Integration fixtures are provisioned through the env-gated seed; the real-DB
  suite passes 19/19.
- Remaining Phase 3 limitations: the real Gemini success path is unverified
  because `GEMINI_API_KEY` is empty; no OCR; DOC/DOCX extraction is not
  implemented; search is keyword-only; rate limits remain in-memory; the JWT
  remains in `sessionStorage`.

## Confirmed decisions (user-approved; each task is still planned and reviewed individually)
1. Client registration = lawyer-created client profile only (name, email, phone).
   No client login account or invitation flow in this phase.
2. Extra case fields/history deferred: no speculative fields or migrations.
   Case implementation uses the existing schema as-is; client case history uses
   the existing Client–Case relationship.
3. Client and case management endpoints are lawyer-only until Phase 6. Enforce
   authentication, role authorization, and lawyer-level record isolation.
4. Seed unchanged (no second seeded lawyer). Cross-lawyer isolation is tested
   with mocked Prisma and Vitest/Supertest, including assertions on query
   `where` arguments, plus real-database integration coverage.
5. Pagination: page defaults to 1, page size defaults to 20, maximum page size
   100. Validate pagination inputs; allowlist sortable fields and sort
   directions; deterministic ordering. Proposed client sorting: name and
   creation date. Proposed case sorting: case number, status, creation date.
   Confirm these fields exist in the schema before implementation.
6. Introduce reusable `requireRole` middleware in Task 2.1, consistent with the
   existing `requireAuth` architecture. Keep authentication and role
   authorization separate.
