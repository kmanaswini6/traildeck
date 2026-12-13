# Phase 3 — Document Intelligence

- **Status:** COMPLETE — implementation and verification
- **Date:** 2026-12-12
- **Worktree:** `C:\Users\siri\traildeck` (branch `br-falling-leaf-b3y8d8wi`)
- **Git state:** all work uncommitted; no commit, push, reset, stash, or discard was performed
- **Scope guard:** no Phase 4 work, no OCR, no vector database, and no semantic search were added

This file is the authoritative Phase 3 record. Earlier progress notes that
reported 124 ordinary tests, 6 integration tests, or a pending search UI are
superseded by the results below.

## Completion criteria

| Criterion | Result |
|---|---|
| Six document-intelligence features implemented | PASS |
| Document search works in the frontend and backend | PASS |
| Ordinary Vitest suite | **209/209 tests, 19 files** |
| Real-database integration suite | **19/19 tests, 4 files** |
| Client production build (`npm run build`) | PASS |
| Client lint (`npm run lint`) | PASS (0 errors, 2 `set-state-in-effect` warnings) |
| Browser E2E | **15/15 steps, Chromium headless** |
| Cross-lawyer isolation verified live | PASS (case, document intelligence, search) |
| Gemini verified, or explicitly blocked by a missing credential | **BLOCKED**: `GEMINI_API_KEY` exists but is empty |
| Standard error schema used by new endpoints | PASS |
| No new dependencies | PASS |

## Delivered features

1. **Document upload and processing status**
   - Existing signed-URL upload flow preserved (PDF, DOC, DOCX, JPG/JPEG, PNG, TXT; 10 MB).
   - Processing state persisted as `PENDING → PROCESSING → COMPLETED/FAILED` with
     `processedAt`, `failedAt`, `failureCount`, and a structured `error`.
   - Processing is triggered after upload and can be retried. A conditional
     database update makes the duplicate-processing guard atomic, so two
     concurrent process requests cannot both claim the same document.

2. **Text extraction**
   - PDF text-layer extraction uses the installed `pdf-parse` v2 API; page
     markers are stripped.
   - TXT extraction uses UTF-8.
   - Scanned/image-only PDFs fail with a clear OCR-required message; OCR is not
     implemented, by scope decision.
   - DOC/DOCX/images are accepted for storage but currently fail processing with
     `UNSUPPORTED_FORMAT`; only PDF and TXT have extractors.

3. **AI summaries**
   - Server-side Gemini provider (`@google/genai`, default model
     `gemini-2.5-flash`, `GEMINI_MODEL` override).
   - The prompt includes the extracted text as untrusted data, requests JSON,
     and validates the response with Zod before persistence.
   - Timeouts and provider failures map to 502/503/504; invalid output is never
     persisted.
   - Without a key the provider returns `NOT_CONFIGURED`, the route responds 503,
     and the UI shows an explicit message instead of a fabricated summary.
   - Real Gemini success path is **not verified** because the configured
     `GEMINI_API_KEY` is empty (see Limitations).

4. **Structured information extraction**
   - Deterministic heuristics extract document type, dates, parties, case
     numbers, monetary amounts, and obligations.
   - Every field carries a source excerpt and confidence; duplicates are removed
     and output is validated before persistence (`extractionMethod: "heuristic"`).

5. **Document intelligence panel**
   - Displays status, failure/retry controls, extracted text, structured fields
     with source excerpts, AI summary with origin/state labels, download, and
     delete confirmation.
   - AI-origin and document-origin data are labelled separately.

6. **Case intelligence**
   - Aggregates the lawyer's owned case documents into counts, a chronological
     timeline, important dates, key facts with source links, and conflict flags.
   - Conflict examples: one date appearing in multiple documents and multiple
     values for the same field. Flags are explicitly marked for human review.
   - Document-origin facts are tagged `document`; AI-origin facts are tagged
     `ai`.

7. **Document search (frontend + backend)**
   - `GET /api/documents/search` searches filename, extracted text, and AI
     summary with parameterized SQL over the lawyer's own cases.
   - Filters: case, processing status, document type. Pagination: 1–50 per page.
   - Frontend `/documents` page provides debounced search, filters, page-size
     selection, previous/next pagination, result excerpts with match origin,
     loading/empty/error/retry states, and links back to the case/document.
   - Navigation entry added; no new UI libraries.

## Verification evidence (2026-12-12)

| Check | Command | Result |
|---|---|---|
| Ordinary tests | `npm test` (server) | 209/209, 19 files |
| Integration tests | `npx vitest run --config vitest.integration.config.js` | 19/19, 4 files |
| Client build | `npm run build` (client) | PASS |
| Client lint | `npm run lint` (client) | PASS, 2 warnings |
| Browser E2E | temporary Python Playwright script (outside repo) | 15/15 steps |
| Mobile responsiveness (390×844) | Playwright viewport check | PASS, 0 px horizontal overflow |
| Fake-PDF rejection | temporary Playwright request script (outside repo) | PASS |
| Orphan sweeper | `node scripts/cleanup-orphaned-uploads.js` | dry-run PASS, 0 objects |

### Browser E2E coverage

The E2E ran against the real backend, real Neon PostgreSQL, and real Neon
storage on `http://localhost:5173` (the CORS `CLIENT_URL`). It verified:

- login as the seeded demo lawyer;
- TXT upload and automatic processing to `COMPLETED`;
- extracted text and structured fields with source excerpts;
- AI summary request returning the documented 503 no-op, with no summary shown;
- case-intelligence counts, timeline, dates, document-origin badges;
- two documents with an overlapping date and conflicting values producing
  conflict flags marked for human review;
- keyword search by date and unique marker, status/type/case filters, empty
  state, page-size change, and page 2 navigation;
- integration-lawyer-b receiving 404 for the case and document intelligence and
  zero search results for the marker;
- deletion of all 12 documents created by the run and return to the empty state;
- mobile viewport 390×844 on `/documents` and the case page with zero horizontal
  overflow and all search controls visible.

No page errors occurred. The only unexpected-response allowance was the
intentional 503 AI-summary request; the four 404s were the intentional isolation
checks.

### Magic-byte negative test

A file declared as `application/pdf` but containing HTML was uploaded with a
valid signed URL. Completion returned `400 UPLOAD_MISMATCH`, no document row was
created, and a second completion with the same token returned
`400 UPLOAD_NOT_FOUND`, proving the rejected object had been deleted.

### Database state after verification

- 3 lawyer users: demo lawyer plus the two integration fixtures
- 1 demo client, 1 demo case (`DEMO-001`)
- 0 documents
- Storage orphan sweep: 0 objects under `cases/`

The integration fixtures are intentionally retained because the opt-in
integration suite requires them. They are created only when
`SEED_INTEGRATION_LAWYERS=true` is passed to the approved seed and use
`SEED_LAWYER_PASSWORD`; no default password was introduced.

## API contract added in Phase 3

All routes require a lawyer JWT and verify ownership of the case. Another
lawyer's identifiers return 404 `NOT_FOUND`.

- `POST /api/cases/:caseId/documents/:documentId/process` — extract and persist
  text/structured fields.
- `GET /api/cases/:caseId/documents/:documentId/extraction-status` — current
  processing state and failure details.
- `POST /api/cases/:caseId/documents/:documentId/intelligence/retry` — retry a
  failed document through the shared processor.
- `GET /api/cases/:caseId/documents/:documentId/intelligence` — document panel
  data (status, text, summary, structured fields, origins, error).
- `POST /api/cases/:caseId/documents/:documentId/summaries` — generate and
  persist a summary; 503 `AI_NOT_CONFIGURED` when the key is absent.
- `GET /api/cases/:caseId/documents/:documentId/summaries` — stored summary.
- `GET /api/cases/:caseId/documents/:documentId/structured-extraction` —
  structured extraction view.
- `GET /api/cases/:caseId/intelligence` — case-level aggregation.
- `GET /api/documents/search` — global keyword search with filters/pagination.

Phase 2 endpoints (clients, cases, documents upload/complete/list/download/
delete) remain unchanged except for the hardening noted below.

## Security review (2026-12-12)

- **Authentication/authorization:** every new route requires a lawyer JWT;
  ownership is checked against the token's user; cross-lawyer access was verified
  live and in tests.
- **File validation:** extension/MIME allowlist, exact size, and magic-byte
  checks (PDF, JPEG, PNG, OLE2 DOC, ZIP-based DOCX, text sanity) before a
  document row is created. Mismatched objects are deleted best-effort.
- **Storage:** private bucket, opaque object keys, short-lived signed URLs,
  attachment disposition for downloads, server-side reads only.
- **Orphaned uploads:** invalid/mismatched objects are removed on completion;
  `server/scripts/cleanup-orphaned-uploads.js` sweeps old unregistered objects
  (dry-run by default, `--apply` to delete, age threshold configurable).
- **Retry safety:** atomic status claim, failed states are persisted, deletion is
  idempotent when the storage object is already missing.
- **Rate limiting:** separate in-memory IP buckets for auth, upload-URL signing,
  completion, processing/retry, AI summaries, and search.
- **Query safety:** search uses parameterized `$queryRaw`; no string
  interpolation of user input; Zod validates all filters.
- **Secrets/logging:** no credential or document text is logged; the client does
  not contain the Gemini key or an API-key pattern; AI calls are server-only.
- **Responses:** Helmet headers, `Cache-Control: no-store`, configured CORS
  origin, standard `{ error: { code, message, details } }` shape, generic 500s
  with no stack traces or database text.

## Known limitations (honest)

1. **Real Gemini path unverified.** `GEMINI_API_KEY` is present in `server/.env`
   but empty. Unit tests cover the provider contract, validation, persistence,
   and error mapping; the live route correctly returns 503 and the UI does not
   fabricate output. Set a non-empty key and rerun the summary flow to close
   this verification gap.
2. **No OCR.** Scanned/image-only PDFs fail with an explicit OCR-required
   message.
3. **DOC/DOCX extraction is not implemented.** Those uploads are stored but
   processing fails with `UNSUPPORTED_FORMAT`.
4. **Structured extraction is heuristic**, not AI-assisted. It is deterministic
   and source-linked but may miss unusual formats.
5. **Keyword search only.** No embeddings, vector database, or semantic search
   (explicit scope decision). `ILIKE` over JSON text has no trigram index; large
   datasets will need one.
6. **Rate limits are in-memory and IP-based.** Behind a reverse proxy, configure
   `trust proxy` and a shared store.
7. **Token storage:** the frontend keeps the JWT in `sessionStorage`; add a
   production CSP and static-host security headers before deployment.
8. **Orphan sweep is manual.** No scheduler or lifecycle policy is configured;
   run the script periodically in deployment.
9. **E2E is not an npm test.** It used a temporary Python Playwright script
   outside the repo; no frontend unit-test framework or dependency was added.
10. **Integration fixtures persist** by design for the opt-in suite. They are
    dev-only and use the seeded password policy.

## Key files changed

- `server/src/documentProcessor.js` — shared extraction/structured pipeline with
  atomic claim and persisted failures.
- `server/src/extraction.js`, `server/src/extraction/info.js` — PDF/TXT
  extraction and heuristic structured extraction.
- `server/src/ai/provider.js`, `server/src/ai/summaries.js` — Gemini provider,
  prompt, validation, persistence.
- `server/src/routes/documents.js`,
  `server/src/routes/documentProcessing.js`,
  `server/src/routes/documentIntelligence.js`,
  `server/src/routes/infoExtraction.js`,
  `server/src/routes/caseIntelligence.js`,
  `server/src/routes/aiSummaries.js`,
  `server/src/routes/documentSearch.js` — API surface.
- `server/src/fileSignatures.js`, `server/src/storage.js` — magic bytes, prefix
  reads, idempotent deletes, object listing.
- `server/scripts/cleanup-orphaned-uploads.js` — orphan sweep.
- `server/prisma/seed.js` — env-gated integration fixtures.
- `client/src/pages/DocumentSearchPage.jsx`,
  `client/src/components/DocumentsSection.jsx`,
  `client/src/pages/CaseProfile.jsx`, `client/src/documentsApi.js`,
  `client/src/App.jsx`, `client/src/components/AppLayout.jsx`,
  `client/src/index.css` — frontend.
