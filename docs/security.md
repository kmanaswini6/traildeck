# TrailDeck Security Documentation (Phase 6.3)

Verified against the code and test suites on 2026-12-14. Anything marked
NOT VERIFIED has not been tested in this environment and must not be
claimed as verified.

## Authorization matrix

Automated in `server/src/security.authorization.integration.test.js`
(real dev DB, four actors). Status codes per actor:

| Endpoint | Anon | CLIENT | Lawyer A (owner) | Lawyer B |
|---|---|---|---|---|
| `GET /health` | 200 | 200 | 200 | 200 |
| `GET /api/clients` | 401 | 403 | 200 | 200 (own only) |
| `GET /api/clients/:id` (A's) | 401 | 403 | 200 | 404 |
| `POST /api/clients/:id/invite` (A's linked) | 401 | 403 | 409 already-linked | 404 |
| `GET /api/cases` | 401 | 403 | 200 | 200 (own only) |
| `GET /api/cases/:id` (A's) | 401 | 403 | 200 | 404 |
| `DELETE /api/cases/:id` (A's empty) | 401 | 403 | 204 | 404 |
| `GET .../hearings` | 401 | 403 | 200 | 404 |
| `GET .../intelligence` | 401 | 403 | 200 | 404 |
| `GET .../timeline` | 401 | 403 | 200 | 404 |
| `GET .../report` | 401 | 403 | 200 | 404 |
| `GET .../missing-documents` | 401 | 403 | 200 | 404 |
| `POST .../ask` (nothing indexed) | 401 | 403 | 409 | 404 |
| `GET .../ask/history` | 401 | 403 | 200 | 404 |
| `POST .../documents/:id/index` (pending doc) | 401 | 403 | 409 | 404 |
| `POST .../documents/:id/process` | 401 | 403 | 200 (handled) | — |
| `GET .../extraction-status` | 401 | 403 | 200 | 404 |
| `PATCH .../documents/:id/sharing` | 401 | 403 | 200 | 404 |
| `POST .../missing-documents/:cat/dismiss` | 401 | 403 | 200 | 404 |
| `GET /api/dashboard` | 401 | 403 | 200 (scoped) | 200 (scoped) |
| `GET /api/documents/search` | 401 | 403 | 200 | 200 (scoped) |
| `GET /api/documents/semantic-search` | 401 | 403 | 200 | 200 (scoped, no A leaks) |
| `GET /api/portal/cases` | 401 | 200 | 403 | 403 |
| `GET /api/portal/cases/:id` | 401 | 200 | 403 | 403 |
| `GET /api/portal/.../download` (shared) | 401 | 200 | 403 | 403 |
| `POST /api/auth/accept-invite` (bad token) | 400 | 400 | 400 | 400 |

Beyond the matrix: cross-lawyer case/document/hearing access returns
uniform 404 everywhere; another client's case and unshared documents
return 404 in the portal; lawyer tokens get 403 on portal routes and
portal (CLIENT) tokens get 403 on lawyer routes. Ownership is always
derived from the verified JWT (`req.userId`) and re-checked against the
database (`requireRole` re-reads the user row).

## Findings and hardening applied

1. **Invite creation rate limit (fixed):** `POST /api/clients/:id/invite`
   now uses `authRateLimiter`.
2. **Oversized bodies (fixed):** Express `entity.too.large` previously fell
   through to a generic 500; now maps to `413 PAYLOAD_TOO_LARGE`. Default
   JSON limit (100 KB) applies to all API routes.
3. **Content-Type / malformed JSON:** non-JSON bodies fail validation with
   `400 VALIDATION_ERROR`; malformed JSON → same. Tested in
   `securityHttp.test.js`.
4. **Real-IP rate limiting:** `trust proxy = 1` (single Render hop) with
   per-IP buckets — verified by an X-Forwarded-For bucket-separation test.
   Limits: auth 100/15min, accept-invite **10**/15min, AI ask 30/15min,
   semantic/keyword search 120/15min, processing/indexing 60/15min,
   storage writes 100/15min.
5. **CSP/headers:** Vercel sends CSP (`connect-src` limited to self,
   `*.onrender.com`, `*.neon.tech` — the configured Neon storage endpoint
   host is under `neon.tech`, verified), `nosniff`, `Referrer-Policy:
   no-referrer`, `X-Frame-Options: DENY`, `Permissions-Policy`. Backend
   Helmet + `Cache-Control: no-store` + no `X-Powered-By` (test-asserted).
6. **Presigned URLs:** 300-second expiry, private bucket, attachment
   disposition on download; portal downloads additionally require
   `sharedWithClient = true` + triple-scoped ownership.
7. **Dependency audits:** client audit reports **0 vulnerabilities**.
   Server *runtime* dependencies are clean; the server audit totals 6
   advisories (4 high, 2 moderate — rechecked 2026-12-14 after new
   disclosures) all inside **dev tooling**: Prisma CLI 6.19 transitive
   deps (`@prisma/config`, `deepmerge-ts`, `effect`) and nodemon's
   `minimatch`. Fixes exist only as major upgrades (prisma 7,
   nodemon 3.1.11), so they are deferred to a deliberate upgrade task
   rather than forced; none run in the production request path.
8. **Secret scans:** full git history (25 commits) and tracked sources
   scanned for credential patterns — none found (one `ask-messages` CSS
   false positive). `.env.example` files contain placeholders only; no
   `.env` is tracked.
9. **Logging:** server logs contain only startup/shutdown lines. No
   passwords, JWTs, invite tokens, questions, answers, or document text
   are logged anywhere (code audit of all `console.*` sites).
10. **Upload hardening:** extension/MIME/size allowlist plus magic-byte
    verification before registration; mismatched objects are deleted;
    fake-extension uploads are rejected (Phase 3 tests).
11. **Dual login entry points (homepage):** the landing page presents
    separate **Lawyer Login** and **Client Login** actions immediately.
    Client mode (`/login?role=client`) offers no self-registration path
    (invitation only) and, after successful password authentication,
    immediately ends the session with a role-mismatch error if the account
    is not a CLIENT — the wrong role never reaches the other area
    (browser-verified). Public registration creates LAWYER accounts only.
12. **Injection/XSS regression suite:** SQL-injection strings are treated
    as plain search text in keyword/semantic/case searches (parameterized
    raw SQL everywhere in app code — no `$queryRawUnsafe` outside the
    spike script's constant DDL); XSS payloads are stored as inert JSON
    text and rendered by React (no `dangerouslySetInnerHTML`/`innerHTML`
    sinks exist in the client); portal detail responses contain no
    extracted text, AI summaries, structured secrets, notes, or storage
    keys (shared-document category is a label only). See
    `securityInjection.integration.test.js` and `securityHttp.test.js`.

## NOT VERIFIED

- **Production storage-bucket CORS** — no production bucket exists yet.
  Required rule is documented in `docs/deployment.md` Step 2 (single
  Vercel production origin, PUT/GET/HEAD, Content-Type). Must be verified
  in the browser against production after deployment; server-side signing
  cannot prove browser CORS.
- **TLS/HSTS at the edge** are provided by Render/Vercel platform
  termination; not independently verifiable from this repo.

## Phase 7 hardening (2026-12-14)

- **Sessions:** short-lived access tokens (default 15m) in HttpOnly cookies
  plus rotating SHA-256-hashed refresh tokens (7d, `/api/auth` path).
  Bearer transport retained for compatibility/tests; cookie-authenticated
  mutations require the `x-csrf-protection: 1` header (any cross-site form
  POST cannot set it). Refresh replay of a rotated token revokes the whole
  token family; logout revokes server-side. SameSite=Lax locally,
  None+Secure in production (cross-site Vercel↔Render) — CSRF header guard
  is what makes None safe here. The SPA still mirrors the access token in
  `sessionStorage` for the legacy Bearer path (documented residual risk).
- **Audit log:** append-only `AuditLog` table (no update/delete code paths
  exist; integrity is app-layer only — DB credentials can still alter rows,
  so this is tamper-resistance, not tamper-proofing). Records login
  success/failure (email hashed), registration, session create/refresh/
  revoke/replay, invite create/accept, case create/delete, document
  upload/download, sharing changes, task lifecycle, and document-request
  lifecycle — actor/action/resource/ip/timestamp only, never content or
  secrets. Ordinary users have no API access to it.
- **Client-upload quarantine:** uploads land under `quarantine/<uuid>`
  (never the case collection), are size/MIME/magic-byte verified, then
  malware-scanned via a command interface (`VIRUS_SCANNER_*` env;
  ClamAV-shaped). **No scanner is installed/configured in dev or prod yet,
  so client submissions currently fail safe with 503
  `SCANNER_NOT_CONFIGURED`** — files are never treated as clean by
  default. Accepted submissions are copied into the case collection as
  private documents (`sharedWithClient=false`); sharing stays a separate
  explicit toggle. Orphan sweeper now also covers `quarantine/`.
- **Distributed rate limiting: NOT CONFIGURED.** Limits remain in-memory
  per instance (documented below); the limiter factory accepts a shared
  store, but no Redis (or other store) is provisioned — multi-instance
  protection is therefore NOT active. Provisioning one needs owner
  approval (external dependency/infra).
- **AI/RAG:** unchanged scoping; prompt-injection structure tests added.
  This is a release blocker for real confidential material until a
  Gemini configuration with acceptable data-use terms is approved.

## Known limitations (honest)

- **JWT in `sessionStorage` (residual):** the SPA mirrors the short-lived
  access token there for the Bearer path; XSS could still read it within
  its 15-minute life. HttpOnly cookies are now primary (see above).
- **In-memory rate limits:** per-instance; reset on restart/redeploy and
  not shared if the backend ever scales beyond one instance. A shared
  store (e.g. Redis) is future work (NOT CONFIGURED — see Phase 7 note).
- **Gemini free-tier data use:** on the free tier, prompts/documents may be
  used by Google to improve products (per pricing page). Paid tier avoids
  this. Extraction/embedding/ask calls send document text to Google —
  configure keys/billing accordingly for real matters.
- **Orphan uploads:** cleanup is a manual script, not a lifecycle rule:
  `node scripts/cleanup-orphaned-uploads.js` (dry-run default; `--apply`
  to delete). Run periodically in production.
- **Stale-processing recovery** relies on heartbeat silence >120s; a
  worker wedged without heartbeating but still alive for >2 minutes
  could have its job reclaimed — the race-safe claim prevents duplicate
  processing, and the loser surfaces `ALREADY_PROCESSING`.
- **Chunking expectations** for missing documents are heuristic keyword
  rules (organizational aid only — see `docs/progress/README.md` Phase 5.3).
