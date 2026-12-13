# TrailDeck Progress Log

## Current status
- **Current phase:** Phase 3 — Document Intelligence (COMPLETE)
- **Current task:** None; Phase 3 implementation and verification closed (2026-12-12)
- **Task status:** Complete — all criteria met; real Gemini verification is explicitly blocked by an empty `GEMINI_API_KEY`
- **Branch:** `br-falling-leaf-b3y8d8wi`
- **Last updated:** 2026-12-12
- **Next task:** Await Phase 4 approval; no Phase 4 work was started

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
