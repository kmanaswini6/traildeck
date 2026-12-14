# TrailDeck Deployment Runbook — Phase 4.1 First Deployment Checkpoint

Exact manual steps for the first production deployment. Local Phase 4.1
readiness code is complete; **no cloud resources have been created and nothing
has been deployed by automation**. Every step below marked “dashboard” is a
human action in that platform’s UI. Never paste secret values into chat, git,
or this file — enter them only in the platform’s environment-variable UI.

## Decisions (locked for 4.1)

- Backend: **Render Web Service, Free plan**, default `*.onrender.com` domain.
- Frontend: **Vercel project**, default `*.vercel.app` production domain.
- Database: a **new, separate Neon PostgreSQL project** (not the dev project).
- Storage: a **new, private Neon S3-compatible bucket** in the production
  Neon project. Cloudinary is not used (the `cloudinary` dependency and
  `CLOUDINARY_*` variables are legacy/unused — leave them unset).
- CORS: backend allows **only the Vercel production origin** (`CLIENT_URL`).
  Vercel preview URLs will be blocked by design.
- `GEMINI_API_KEY`: **left unset in production** for this checkpoint. AI
  summary endpoints then return `503 NOT_CONFIGURED`; no output is fabricated.
  Phase 4.4 indexing behaves the same way when unset: documents remain
  `NOT_INDEXED` (auto-indexing is skipped) and
  `POST /api/cases/:caseId/documents/:documentId/index` returns
  `503 EMBEDDING_NOT_CONFIGURED`. Setting a production key (plus optional
  `GEMINI_EMBEDDING_MODEL`, default `gemini-embedding-001`, 768 dims) enables
  automatic indexing after extraction — decide this deliberately, as it
  spends provider quota per processed document.
- Seed data: **demo seed only** (one demo lawyer, one demo client, one demo
  case). Integration-test fixtures are never seeded in production.
- Node runtime: **22** (`.nvmrc` in `client/` and `server/`; `engines >=22.12.0`).

## Architecture

```
Browser ──HTTPS──▶ Vercel (client/, Vite SPA, vercel.json rewrites+headers)
   │                    │
   │                    │ VITE_API_URL (build-time)
   │                    ▼
   │              Render Web Service (server/, node src/server.js)
   │                    ├──▶ Neon PostgreSQL (prod project)
   │                    │      DATABASE_URL = pooled string (app traffic)
   │                    │      DIRECT_URL    = direct string (migrations)
   │                    └──▶ Neon Storage bucket (presigned PUT/GET, 300s)
   └── direct browser PUT/GET to presigned storage URLs (bucket CORS applies)
```

## Environment variables (names only)

### Render backend service

| Variable | Required | Value guidance |
|---|---|---|
| `NODE_ENV` | yes | `production` |
| `DATABASE_URL` | yes | Prod Neon **pooled** connection string |
| `DIRECT_URL` | yes | Prod Neon **direct** (non-pooled) connection string |
| `JWT_SECRET` | yes | Fresh random secret, ≥32 characters, generated for production only. Never reuse the dev value. |
| `JWT_EXPIRES_IN` | optional | Defaults to `1d` |
| `CLIENT_URL` | yes | Exact Vercel production origin, e.g. `https://traildeck.vercel.app` — **no trailing slash**, no wildcard |
| `NEON_STORAGE_ENDPOINT` | yes | Prod bucket S3 endpoint (HTTPS) |
| `NEON_STORAGE_REGION` | yes | Prod bucket region |
| `NEON_STORAGE_BUCKET` | yes | Prod bucket name |
| `NEON_STORAGE_ACCESS_KEY_ID` | yes | Prod bucket access key |
| `NEON_STORAGE_SECRET_ACCESS_KEY` | yes | Prod bucket secret key |
| `PORT` | **do not set** | Render assigns it automatically |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | **leave unset (4.1 decision)** | Summaries return 503 until a key is added deliberately |
| `SEED_LAWYER_EMAIL` / `SEED_LAWYER_PASSWORD` | seed step only | Set only while seeding (Step 6), then remove from the service |
| `SEED_INTEGRATION_LAWYERS` | **never in production** | Dev-only test fixtures |
| `CLOUDINARY_*` | **never** | Unused legacy variables |

Generate a production `JWT_SECRET` locally without printing it into history,
for example with your OS password manager / a secrets generator, and paste it
only into the Render dashboard.

### Vercel frontend project

| Variable | Scope | Value |
|---|---|---|
| `VITE_API_URL` | **Production only** | `https://<render-service-name>.onrender.com` (no trailing slash required; trailing slashes are stripped) |

`VITE_API_URL` is baked into the browser bundle at build time — changing it
requires a new Vercel deployment. It must never contain a secret.
Preview deployments intentionally get no production `VITE_API_URL` and are
blocked by backend CORS; that is the accepted 4.1 behaviour.

## Step 1 — Create the production Neon project (dashboard)

1. In the Neon console create a **new project** (separate from development),
   in a region close to the Render service region.
2. Open its connection details and copy:
   - the **pooled** connection string → future `DATABASE_URL`;
   - the **direct** connection string → future `DIRECT_URL`.
3. Confirm the database exists and is empty. Do not point any existing local
   `server/.env` value at this project in a committed file.

## Step 2 — Create the production storage bucket + CORS (dashboard)

1. In the production Neon project’s Storage area, create a **private** bucket,
   e.g. `traildeck-prod-documents`.
2. Create an access key pair for the backend and record all five
   `NEON_STORAGE_*` values for Step 4.
3. Configure bucket **CORS** so browsers can use presigned URLs:
   - Allowed origin: the future Vercel production origin
     (`https://<your-project>.vercel.app`) — if the domain is not known yet,
     complete Steps 4–5 first, then return and set this rule before Step 7.
   - Allowed methods: `PUT`, `GET`, `HEAD`.
   - Allowed headers: `Content-Type`.
   - Expose headers: `ETag`, `Content-Length`.
   - Max age: `600` (seconds) is a reasonable value.
4. Note the endpoint hostname. `client/vercel.json` CSP currently allows
   `connect-src https://*.onrender.com https://*.neon.tech`. If the bucket
   endpoint host is **not** under `*.neon.tech`, add its exact
   `https://<endpoint-host>` to `connect-src` in `client/vercel.json` and
   redeploy the frontend, otherwise browser uploads/downloads will be
   CSP-blocked even though server-side calls succeed.

## Step 3 — Provision the production database schema (baseline)

> **Why not `prisma migrate deploy` on the empty prod database?**
> Verified in Phase 4.1: all four pre-existing migrations are applied in the
> development database with checksums matching disk, so they must not be
> edited. However, replaying them in timestamp order on a fresh database
> fails: `20261211192942_add_document_processing` drops
> `Document_status_idx`/`Document_caseId_status_idx` *before*
> `20261215143000_add_document_processing` creates them. (In dev they ran
> create-then-drop, which is why the indexes do not currently exist there.)
> The forward-only fix shipped in 4.1 is the new migration
> `20261216120000_ensure_document_status_indexes` plus matching
> `@@index` declarations in `schema.prisma`. Fresh databases are therefore
> provisioned from a generated **baseline** and marked applied — the standard
> Prisma baselining workflow. Existing databases (dev) simply apply the new
> migration with `prisma migrate deploy`.

Run from the `server/` directory, in a terminal where you set the production
**direct** connection string only as a shell environment variable for these
commands (never write it into a tracked file or commit it):

```powershell
# 1. Generate the baseline SQL from the current schema (review the output).
npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script --output baseline.sql

# 2. Create the pgvector extension first (Phase 4.3): the baseline contains
# vector(768) columns, which Postgres rejects until the extension exists.
# `prisma migrate diff` does not emit CREATE EXTENSION, so run this one
# statement in the Neon dashboard SQL editor (or prepend it to baseline.sql
# and review):
#   CREATE EXTENSION IF NOT EXISTS vector;
# 3. Apply it to the EMPTY production database via the direct string.
$env:DATABASE_URL = '<production DIRECT connection string>'
npx prisma db execute --file baseline.sql --schema prisma/schema.prisma

# 4. Record every existing migration as applied (history only; no SQL runs).
npx prisma migrate resolve --applied 20261012200706_init_core_models
npx prisma migrate resolve --applied 20261211220000_add_documents
npx prisma migrate resolve --applied 20261211192942_add_document_processing
npx prisma migrate resolve --applied 20261215143000_add_document_processing
npx prisma migrate resolve --applied 20261216120000_ensure_document_status_indexes
npx prisma migrate resolve --applied 20261217120000_add_document_chunks
npx prisma migrate resolve --applied 20261218120000_add_chat_messages
npx prisma migrate resolve --applied 20261219120000_add_hearings
npx prisma migrate resolve --applied 20261220120000_add_missing_document_dismissals
npx prisma migrate resolve --applied 20261221120000_add_client_portal

# 5. Verify history is complete and current.
npx prisma migrate status

Remove-Item Env:DATABASE_URL
Remove-Item baseline.sql
```

Before applying the baseline, double-check in the Neon dashboard that the
direct string belongs to the **production** project — this is the
irreversible-purpose command in the runbook (it writes schema to an empty
database). On existing databases, the 4.3 migration applies normally with
`prisma migrate deploy` (it creates the extension itself); the manual
extension step above is only for the fresh-database baseline path, because
`migrate resolve --applied` records history without running SQL.

Future schema changes after 4.1: create a normal Prisma migration, then apply
with `npx prisma migrate deploy` using `DIRECT_URL` (Render pre-deploy command
or a one-off job) **before** rolling out code that needs the new schema.
Delete the generated `baseline.sql`; it is a one-time artifact, not source.

## Step 4 — Create the Render backend service (dashboard or Blueprint)

Option A — Blueprint: Render dashboard → **New** → **Blueprint**, connect this
repository; Render reads `render.yaml` (service `traildeck-api`, root `server`,
Free plan, build `npm ci --include=dev && npx prisma generate`,
start `npm start`, health check `/health`). Enter every `sync: false` secret
when prompted. Do not add `GEMINI_API_KEY`.

Option B — Manual Web Service with identical settings:

| Setting | Value |
|---|---|
| Runtime | Node |
| Root Directory | `server` |
| Build Command | `npm ci --include=dev && npx prisma generate` |
| Start Command | `npm start` |
| Health Check Path | `/health` |
| Plan | Free |

Environment variables: the Render table above. `CLIENT_URL` cannot be final
until Step 5 gives you the Vercel production URL — set a placeholder now if
required to deploy, and correct it in Step 5. The backend still passes
`/health` meanwhile (health checks do not depend on CORS).

Deploy and wait for the service to become live. Note its URL:
`https://traildeck-api.onrender.com` (or the name you/the blueprint chose).

Free-plan expectations: the service sleeps when idle; first request after
idle (and Neon compute wake-up) can take up to a minute. Do not mistake a
slow cold start for a failed deploy — check `/health` and `/ready` after
allowing warm-up time.

## Step 5 — Create the Vercel frontend project (dashboard), then fix CORS

1. Vercel dashboard → **Add New** → **Project**, import this repository.
2. Settings: **Root Directory** `client`, Framework Preset **Vite**
   (Build Command `npm run build`, Output Directory `dist`).
   `client/vercel.json` supplies the SPA rewrite (`/(.*)` → `/index.html`)
   and security headers; no dashboard rewrite is needed.
3. Environment Variables → **Production scope only**:
   `VITE_API_URL=https://<render-service>.onrender.com`.
4. Deploy. Copy the production domain, e.g. `https://traildeck.vercel.app`.
5. In Render, set `CLIENT_URL` to that exact origin (no trailing slash) and
   redeploy/restart the backend so the new value is picked up.
6. Back in Neon Storage, ensure the bucket CORS allowed origin (Step 2)
   matches the same production origin.

## Step 6 — Seed demo data only (one-off)

Seed **after** Steps 3–5. Run from `server/` in a terminal where production
values exist only as shell variables (the seed uses the pooled
`DATABASE_URL`). Use a fresh, strong demo password stored in your password
manager; the seed refuses passwords under 8 characters and has no default.
The seed is idempotent (`upsert`s), but note it does not rotate an existing
demo password on re-runs (`update: {}` in `server/prisma/seed.js`).

```powershell
$env:DATABASE_URL = '<production pooled connection string>'
$env:DIRECT_URL = '<production direct connection string>'
$env:SEED_LAWYER_PASSWORD = '<fresh demo password from your password manager>'
# SEED_LAWYER_EMAIL defaults to demo.lawyer@traildeck.local — override only if intended.
# SEED_INTEGRATION_LAWYERS must remain unset.
npx prisma db seed
Remove-Item Env:DATABASE_URL, Env:DIRECT_URL, Env:SEED_LAWYER_PASSWORD
```

Verify afterwards in the app (Step 7): exactly the demo lawyer can log in and
sees one demo client and one demo case (`DEMO-001`), with no documents.
If `SEED_*` variables were added to the Render service for any reason, remove
them once seeding succeeds.

## Step 7 — Production smoke tests

Run in this order; stop and fix at the first failure. Replace `<api>` and
`<web>` with the real default domains.

1. Liveness/readiness:
   - `GET https://<api>/health` → `200 {"status":"ok"}`
   - `GET https://<api>/ready` → `200 {"status":"ready"}` (allow cold-start time)
   - `GET https://<api>/nope` → `404` with the standard
     `{"error":{"code":"NOT_FOUND","message":...,"details":[]}}` shape
2. CORS: load `https://<web>` — the app must reach the API (login page loads,
   no CORS errors in the browser console). A request from any other origin
   must not receive an `Access-Control-Allow-Origin` header.
3. Auth + demo data: log in as the demo lawyer; clients list shows Demo
   Client; cases list shows `DEMO-001`.
4. Document flow in a real browser (proves storage CORS + CSP): open the demo
   case, upload a small `.txt` file, wait for processing to reach
   `COMPLETED`, download it, then delete the document. Server-side-only
   checks cannot prove this path.
5. Search: search for a word from the uploaded text before deleting it
   (optional but recommended at this point in the sequence).
6. AI summaries: request a summary (if still possible before deletion) or
   observe the UI message — expect the explicit not-configured behaviour
   (`503`, code `NOT_CONFIGURED`/`AI_NOT_CONFIGURED` path), never a fabricated
   summary and never a 500 with internals.
7. SPA deep links: refresh the browser on `/login` and on a case URL such as
   `/cases/<demo-case-id>` — the app must load (validates `vercel.json`).
8. Isolation spot-check: a second lawyer account (register via the UI) must
   get `404` for the demo case/document URLs and zero search hits for demo
   content. Delete that throwaway account’s data afterwards if prompted —
   accounts cannot be self-deleted in the UI, so prefer skipping this step
   if a leftover test account is unacceptable for the checkpoint; the
   automated test suite already covers isolation.
9. Logs & hygiene: Render and Vercel logs show no secrets, stack traces, or
   document contents. In Neon, confirm only the expected tables/rows exist.
   Optionally run the orphan sweep in dry-run mode against production
   storage credentials (one-off shell, never committed env files):
   `node scripts/cleanup-orphaned-uploads.js` (dry-run unless `--apply`).

Clean up smoke artifacts (uploaded test document, any test records) so the
production state remains demo-seed-only.

## Step 8 — Rollback

- Frontend: Vercel → Deployments → promote the previous production deployment.
- Backend: Render → Deploys → redeploy the previous commit.
- Database: migrations are additive and forward-only; there are no down
  migrations. Roll back data by restoring a Neon branch/point-in-time restore
  according to your Neon plan, then redeploy matching code. Never edit an
  applied migration file to “undo” a release.
- CORS/domain mistakes: fix `CLIENT_URL` (Render) / `VITE_API_URL` (Vercel,
  requires redeploy) and the bucket CORS origin to the exact production
  origin; do not widen CORS to `*` as a workaround.

## Known 4.1 limitations (accepted)

- Render Free: cold starts after idle; single instance, so in-memory rate
  limits reset on redeploy and are not shared.
- Vercel preview deployments cannot call the production API (no preview
  `VITE_API_URL`, backend CORS is production-origin only) — by decision.
- AI summaries, document indexing, Ask, and semantic search disabled until a
  production `GEMINI_API_KEY` is deliberately added to Render (then restart;
  no redeploy needed for env-only change). Optional tuning:
  `GEMINI_EMBEDDING_MODEL` (default `gemini-embedding-001`),
  `RAG_MAX_COSINE_DISTANCE` (default `0.40`, tuned in Phase 4.8 evaluation —
  see `docs/phase-4-evaluation.md`), `SEMANTIC_SEARCH_MAX_COSINE_DISTANCE`
  (default `0.55`). Re-indexing a document whose indexing then fails keeps
  its previous chunks; retrieval filters to `indexStatus = INDEXED`.
- JWT remains in browser `sessionStorage` (unchanged from earlier phases);
  CSP/`nosniff`/framing headers are now set by `client/vercel.json`.
- Orphan-upload cleanup is a manual script, not a scheduled lifecycle rule.

## Phase 6.4 final execution checklist (APPROVAL REQUIRED)

Nothing below has been executed. Each phase needs explicit owner approval
before a human (dashboard owner) or operator performs it. Secrets are
entered only in platform dashboards � never in chat or git.

### A. Resources to create (free tiers chosen; confirm before creating expense)
1. Neon: new production project (region near Render), note pooled + direct strings.
2. Neon Storage: private bucket `traildeck-prod-documents` + access keys;
   CORS: origin = future Vercel prod URL, PUT/GET/HEAD, Content-Type,
   expose ETag/Content-Length, max-age 600. Verify CSP host coverage
   (`client/vercel.json` allows `*.neon.tech` + `*.onrender.com`).
3. Gemini: NEW production API key (never reuse dev). Generation + embeddings.
4. JWT_SECRET: fresh 48+ random bytes, production-only.

### B. Database (after A)
1. Fresh DB: Step 3 baseline � create `vector` extension FIRST (SQL editor),
   generate + REVIEW baseline.sql, apply via DIRECT_URL, record all
   10 migrations with `migrate resolve --applied`, verify
   `prisma migrate status` = up to date. Take a Neon branch/snapshot first.
   (Existing DB alternative: `prisma migrate deploy` with DIRECT_URL.)
2. Rehearse migrations on a Neon branch of production before the real run
   when a branch already exists; diff row counts before/after.

### C. Backend (Render)
1. Blueprint from `render.yaml` (or manual values in Step 4), Free plan,
   rootDir `server`, build `npm ci --include=dev && npx prisma generate`,
   start `npm start`, healthCheckPath `/health`.
2. Env (dashboard only): NODE_ENV, DATABASE_URL (pooled), DIRECT_URL,
   JWT_SECRET, CLIENT_URL (set after Step D), NEON_STORAGE_*, GEMINI_API_KEY.
3. Deploy; wait for /health 200 (allow free-tier cold start), then /ready 200.

### D. Frontend (Vercel)
1. Import repo, Root Directory `client`, Vite preset.
2. Env Production scope only: VITE_API_URL=https://<render-service>.onrender.com.
3. Deploy; copy production domain; set Render CLIENT_URL to that exact
   origin (no trailing slash) and restart backend; finish bucket CORS origin.

### E. Demo data + smoke (after B�D healthy)
1. Warm-up: open /health + /ready, log in once, wait ~1 min on free tier.
2. Run demo seed ONLY with explicit approval:
   SEED_DEMO_DATASET=true (+ DEMO_SEED_ALLOW_PRODUCTION=true), then work
   through docs/demo-script.md + Step 7 smoke tests. Fallback:
   docs/demo/ screenshots + demo-rehearsal.webm.
3. Rollback: Vercel promote previous deployment; Render redeploy previous
   commit; DB is forward-only (restore Neon branch/PITR) � never edit
   applied migrations. See Step 8.

### F. Freeze (after smoke passes)
Owner approves, then: merge branch to main, delete obsolete branches
(owner confirms), tag `v1.0`, attach docs/release-notes-v1.0.md.

### Phase 7 environment additions (set in Render dashboard)
- `JWT_EXPIRES_IN=15m` (access tokens are short-lived; refresh tokens carry the session, `REFRESH_TOKEN_DAYS=7` optional).
- `VIRUS_SCANNER_ENABLED=true` + `VIRUS_SCANNER_BINARY`/`VIRUS_SCANNER_ARGS` once a scanner (e.g. ClamAV) is installed — client document uploads fail safe with 503 until then. Do NOT mark uploads clean by disabling this.
- Distributed rate limiting (Redis) is NOT configured; limits are in-memory per instance (single Render instance). Provisioning a store needs owner approval.
- Production env validation at boot: missing CLIENT_URL/storage vars refuse startup (names only in logs).
