# TrailDeck API Reference

Base conventions:

- Auth: `Authorization: Bearer <JWT>` on all but public endpoints.
- Errors: `{ "error": { "code": string, "message": string, "details": [] } }`
  with standard HTTP statuses (400 validation, 401 unauthenticated,
  403 wrong role, 404 missing **or not owned**, 409 conflicts,
  413 oversized body, 429 rate limited, 502/503/504 provider failures).
- Ownership: every lawyer query is scoped by the token's user id;
  cross-owner resources return 404. Portal queries additionally scope by
  the linked Client record.
- Rate limits are per-IP per-endpoint bucket (see `docs/security.md`).

## Health

| Endpoint | Auth | Description |
|---|---|---|
| `GET /health` | public | Liveness `{status:"ok"}` (no DB) |
| `GET /ready` | public | Readiness: DB `SELECT 1` within 3s, else 503 `NOT_READY` |

## Auth

| Endpoint | Auth | Description |
|---|---|---|
| `POST /api/auth/register` | public | Creates a **LAWYER** account (body role ignored) → 201 `{user, token}` |
| `POST /api/auth/login` | public | `{email, password}` → `{user, token}`; identical 401 for unknown email/wrong password |
| `POST /api/auth/accept-invite` | public, strict limit | `{token, password}` → creates CLIENT user linked to the invited Client → 201 `{user, token}`; bad/expired/used token → generic `400 INVALID_INVITE` |
| `POST /api/auth/refresh` | refresh cookie | Rotates refresh token, sets new cookies → `{user, token}`; replay revokes the token family → 401 |
| `POST /api/auth/logout` | any | Revokes presented refresh token, clears cookies → 204 |
| `GET /api/auth/me` | any | Current safe user |

Sessions: login/register/accept also set HttpOnly `access_token` (15m) and
`refresh_token` (7d, `/api/auth` path) cookies. Cookie-authenticated
mutations require header `x-csrf-protection: 1` (else `403 CSRF_FAILED`);
Bearer requests are exempt. The SPA auto-refreshes once on 401.

## Clients (LAWYER)

| Endpoint | Description |
|---|---|
| `POST /api/clients` | Create client (`name`, optional `email`/`phone`) |
| `GET /api/clients?q=&page=&pageSize=&sortBy=&order=` | Paginated list |
| `GET /api/clients/:id` | Profile incl. case history + `portalActive` |
| `PATCH /api/clients/:id` | Update name/email/phone (null clears) |
| `DELETE /api/clients/:id` | 409 `CLIENT_HAS_CASES` if cases exist |
| `POST /api/clients/:id/invite` | One-time portal invitation (7 days); token returned **once**; revokes older unused invites; 409 `CLIENT_ALREADY_LINKED` |

## Cases (LAWYER)

| Endpoint | Description |
|---|---|
| `POST /api/cases` | Create case for an owned client |
| `GET /api/cases` | Paginated/filterable list (q, status, clientId, sort) |
| `GET /api/cases/:id` | Case with client |
| `PATCH /api/cases/:id` | Update editable fields |
| `DELETE /api/cases/:id` | 409 `CASE_HAS_DOCUMENTS` / `CASE_HAS_HEARINGS` when related records exist |

## Documents (LAWYER, case-scoped)

| Endpoint | Description |
|---|---|
| `POST .../documents/upload-url` | Signed PUT URL (validates name/mime/size ≤10MB) |
| `POST .../documents/complete` | Verify uploaded object (size + magic bytes) and register |
| `GET .../documents` | List documents of the case |
| `GET .../documents/:id/download` | Signed download URL (300s) |
| `PATCH .../documents/:id/sharing` | `{sharedWithClient: boolean}` — portal visibility opt-in |
| `DELETE .../documents/:id` | Deletes storage object + row (409-safe retry after storage failure) |
| `POST .../documents/:id/process` | Run/complete extraction (+ structured pass, auto-index when configured); stale-heartbeat reclaim included |
| `GET .../documents/:id/extraction-status` | Processing status + extracted text |
| `POST .../documents/:id/index` | (Re-)index embeddings; 409 `DOCUMENT_NOT_PROCESSED` / `INDEXING_IN_PROGRESS`; 503 when embeddings unconfigured |
| `POST|GET .../documents/:id/summaries` | Generate (Gemini, validated) / fetch AI summary; 503 `AI_NOT_CONFIGURED` when no key |
| `GET .../documents/:id/structured-extraction` | Heuristic extracted fields |
| `GET .../documents/:id/intelligence` | Aggregated document intelligence panel data |
| `POST .../documents/:id/intelligence/retry` | Retry processing (FAILED/PENDING, or stale PROCESSING recovery) |

## Case intelligence, timeline, report, hearing & missing documents

| Endpoint | Auth | Description |
|---|---|---|
| `GET /api/cases/:id/intelligence` | LAWYER | Aggregated dates/facts/timeline/conflicts from documents |
| `GET /api/cases/:id/timeline` | LAWYER | Chronological events: case created, uploads, hearings, extracted dates ("Extracted, verify") |
| `GET /api/cases/:id/report` | LAWYER | Full printable case report payload (provenance-labelled sections) |
| `POST/GET /api/cases/:id/hearings?status=&when=upcoming\|past` | LAWYER | Create/list hearings (date-ascending) |
| `PATCH/DELETE /api/cases/:id/hearings/:hearingId` | LAWYER | Update/delete hearing |
| `GET /api/cases/:id/missing-documents` | LAWYER | Expected vs present categories + potentially-missing list |
| `POST/DELETE /api/cases/:id/missing-documents/:category/dismiss` | LAWYER | Acknowledge / undo acknowledgement |

## Ask (case-scoped RAG, LAWYER)

| Endpoint | Description |
|---|---|
| `POST /api/cases/:id/ask` `{question}` | Grounded answer from top-6 case chunks over the distance threshold; 409 `NO_INDEXED_DOCUMENTS`; fixed not-found answer (no generation) when nothing passes; citations validated against retrieved set |
| `GET /api/cases/:id/ask/history` | Conversation + `hasIndexedDocuments` |

## Search & dashboard (LAWYER)

| Endpoint | Description |
|---|---|
| `GET /api/documents/search?q=&status=&type=&caseId=&page=&pageSize=` | Keyword search (filename/text/summary) |
| `GET /api/documents/semantic-search?q=&page=&limit=` | Vector similarity across own cases; 503 when embeddings unconfigured |
| `GET /api/dashboard` | Counts, upcoming hearings, recent cases/documents/AI activity, potentially-missing summaries |

## Tasks (LAWYER)

| Endpoint | Description |
|---|---|
| `POST /api/tasks` | Create task (optional owned case link, dueAt, priority, status, notes) |
| `GET /api/tasks?status=&priority=&caseId=&when=overdue\|today\|upcoming&q=&sortBy=dueAt\|priority\|createdAt&order=&page=&pageSize=` | Filtered/sorted/paginated own tasks |
| `PATCH /api/tasks/:id` | Update fields (status changes maintain `completedAt`) |
| `DELETE /api/tasks/:id` | Delete own task |
| `POST /api/tasks/:id/complete` / `POST /api/tasks/:id/reopen` | Guarded transitions (409 `INVALID_TRANSITION`) |

Cases with tasks cannot be deleted (`409 CASE_HAS_TASKS`).

## Client document requests

Lawyer (case-scoped): `POST/GET /api/cases/:caseId/requests`,
`GET/PATCH /:requestId`, `POST /:requestId/cancel`,
`POST /:requestId/request-replacement`,
`POST /:requestId/accept` (copies quarantine → private case document),
`POST /:requestId/reject {reason}`,
`GET /:requestId/submissions/:submissionId/download` (review download).
Recipient is always the case's client; submissions serialize without
storage keys; statuses REQUESTED → UPLOADED → ACCEPTED/REJECTED/CANCELLED.

Portal (CLIENT): `GET /api/portal/requests`,
`GET /api/portal/requests/:requestId`,
`POST /api/portal/requests/:requestId/upload-url` (quarantine presign),
`POST /api/portal/requests/:requestId/submit` (HEAD + magic-byte +
malware-scan verification; 503 `SCANNER_NOT_CONFIGURED` when no scanner
is configured — fail-safe, never silently clean).

## Client portal (CLIENT only)

| Endpoint | Description |
|---|---|
| `GET /api/portal/cases` | Own cases (basic fields) |
| `GET /api/portal/cases/:caseId` | Case + SCHEDULED hearings (date/court/purpose) + shared documents |
| `GET /api/portal/cases/:caseId/documents/:documentId/download` | Signed URL for shared documents only; everything else 404 |
| `GET /api/portal/requests` (+ `/:requestId`) | Own document requests with plain-language statuses and submission history (no storage keys) |
| `POST /api/portal/requests/:requestId/upload-url` / `submit` | Quarantine upload + verified submission (see above) |

Cross-case grounded Q&A does not exist by design: Ask is always scoped to
one owned case; semantic search is read-only retrieval across own cases.
