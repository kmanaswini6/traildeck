# TrailDeck Viva Preparation

How each concept works, how TrailDeck uses it, and two likely questions per
concept with model answers. Technical level: BTech CSE project demonstration.

## 1. React

React is a component-based UI library: the interface is a tree of components
rendering from state+props, and React's reconciler updates only the changed
DOM parts. Hooks (`useState`, `useEffect`, `useCallback`) manage local state
and side effects. TrailDeck's frontend is React throughout — pages for
dashboard/cases/documents, reusable components (DocumentsSection,
AskCasePanel, HearingsSection, TimelineSection), and context for auth.

Q: Why not plain HTML/JS + server templates?
A: The UI is highly interactive (upload progress, per-document panels, chat,
search modes). React state keeps these views consistent without page
reloads, and components are reused across lawyer and portal experiences.

Q: How do you avoid stale state/race conditions in async UI?
A: Centralized API layer with a registerable token provider; request
sequencing in search (request-id guard) and cleanup flags in effects so
superseded responses can't overwrite newer ones.

## 2. Vite

Vite is the dev/build tool: native ES modules served on demand in
development (near-instant startup/HMR) and Rollup production bundles via
`vite build`. Environment variables prefixed `VITE_` are inlined at build
time. TrailDeck uses Vite for the React app; `VITE_API_URL` points the
bundle at the Render backend (which is why changing it needs a redeploy).
Production CSS handles print styles for the case report.

Q: Why does `VITE_API_URL` need a rebuild to change?
A: Vite replaces `import.meta.env` at build time — there is no runtime config
in a static bundle. The value is baked into the JS.

Q: Development vs production differences?
A: Dev serves unbundled ESM with HMR from the Vite server; production serves
the hashed static bundle from Vercel, with SPA rewrites for client routes.

## 3. REST APIs

REST models resources with URLs and HTTP verbs, stateless requests, and
representation returns (JSON here). TrailDeck's API is resource-oriented:
`/api/cases/:id/documents/:docId/process`, status codes carry semantics
(200/201/204, 400 validation, 401, 403, 404, 409 conflicts, 502/503
provider failures), and one standard error envelope everywhere.

Q: Why 404 instead of 403 for other users' resources?
A: Existence hiding — a 403 confirms the resource exists. Returning 404 for
not-owned resources prevents enumeration of other lawyers' matters.

Q: Idempotency?
A: GETs are safe; PATCH/DELETE here are naturally idempotent; POST creates
are guarded where it matters (unique constraints, atomic claims) rather
than by idempotency keys.

## 4. Express

Express is a middleware framework: requests flow through ordered handlers
(helmet → CORS → JSON parser → routers → error handler) and each can
short-circuit. TrailDeck mounts routers per resource; `mergeParams` lets
case-scoped routers read `:caseId`; the central error handler guarantees
the standard error shape and never leaks stack traces.
`trust proxy = 1` makes `req.ip` correct behind Render's single proxy hop,
which the per-IP rate limiters depend on.

Q: How does the error-handling middleware work?
A: Four-argument `(err, req, res, next)` handlers registered last catch
anything passed via `next(err)` or thrown in async handlers; known error
types (malformed JSON, oversized body, storage-not-configured) map to safe
responses, everything else becomes a generic 500.

Q: Why multiple routers mounted at the same path?
A: Feature routers (documents, processing, intelligence, indexing, ask)
compose at `/api/cases/:caseId/documents`; each is independently testable
and middleware order in the documents router enforces case ownership.

## 5. PostgreSQL

PostgreSQL is a relational database with strong constraints — foreign keys,
unique indexes, enums (we use native enums for statuses) — and extensions
like pgvector. TrailDeck stores users, clients, cases, documents, chunks,
embeddings, hearings, chat messages, invites, and dismissals there, on
Neon (serverless Postgres with pooling and scale-to-zero compute).

Q: Why relational + vectors in one DB instead of a separate vector DB?
A: Ownership filtering ("this lawyer's chunks in this case") is a relational
predicate + vector ranking in one query — transactional consistency and
one backup/retention story. Scale here doesn't justify a second system.

Q: Pooled vs direct connections?
A: App traffic uses the pooled (PgBouncer) URL; migrations use the direct
URL so DDL isn't mangled by transaction pooling. Prisma supports both via
`url`/`directUrl`.

## 6. Prisma

Prisma is a typed ORM: `schema.prisma` declares models, the CLI generates a
type-safe client, and migrations are SQL files applied in timestamp order.
TrailDeck uses it for all relational access; relationship deletes are
declared in-schema (Restrict for legal records, Cascade only where child
rows are meaningless alone: chunks, chat, dismissals).

Q: What is `Unsupported("vector(768)")`?
A: Prisma has no first-class vector type, so the field is declared
Unsupported: Prisma validates and migrates it but the typed client can't
read/write it — vector SQL goes through parameterized raw queries.

Q: Why handwrite migrations sometimes?
A: Extensions (`CREATE EXTENSION vector`) and idempotent guards
(`CREATE INDEX IF NOT EXISTS`) aren't generated by Prisma diff; also,
already-applied migrations must never be edited (checksum verification) —
fixes go forward in new migrations.

## 7. JWT

JSON Web Tokens are signed, self-contained tokens: header + claims +
HMAC-SHA256 signature (HS256 here). Claims are `sub` (user id) and `role`
plus standard `exp`. The server verifies signature and expiry on every
request; no server-side session store is needed. TrailDeck's known
limitation: the SPA stores the token in `sessionStorage` (XSS-accessible),
mitigated by CSP and no third-party scripts; `requireRole` re-reads the DB
row so deleted/demoted users lose access immediately despite a valid token.

Q: Why not opaque session tokens?
A: Stateless verification scales without a session store, and role changes
are handled by the DB re-read. Trade-off: revocation before expiry isn't
native — hence the DB check in role guards.

Q: What's in the token and what must never be?
A: Only `sub`, `role`, `iat`, `exp`. Never passwords or PII beyond ids —
anyone holding the token can read claims (signature prevents forgery, not
reading).

## 8. bcrypt

bcrypt hashes passwords with a per-password random salt and tunable cost
factor (10 rounds here); verification recomputes and compares in constant
time. Passwords are hashed client-work-first on the server and never stored
or logged in plaintext. TrailDeck also caps passwords at 72 bytes (bcrypt's
effective limit) during validation.

Q: Why not SHA-256 the password?
A: Fast hashes are brute-forceable; bcrypt is deliberately slow and salted.
SHA-256 would let attackers try billions of guesses/sec on a leak.

Q: Timing attacks on login?
A: Unknown emails run a dummy bcrypt compare so responses don't reveal
whether an account exists; error bodies are identical too.

## 9. Signed (presigned) URLs

A presigned URL carries an AWS-style cryptographic signature over the
method, key, expiry, and bound headers, authorizing one operation without
credentials in the client. TrailDeck signs PUT (upload, content-type/length
bound) and GET (download, attachment disposition) URLs with 300s expiry;
bytes flow browser↔storage directly, and the server verifies magic bytes
after upload before registering anything.

Q: Why not proxy files through the API?
A: Bandwidth/memory and timeouts — direct transfer keeps large files off
the app server; the server still authorizes every operation at signing time.

Q: What stops a client uploading HTML as a ".pdf"?
A: Completion-time magic-byte sniffing plus extension/MIME allowlist:
contents must match the declared type or the object is deleted best-effort
and registration refused.

## 10. PDF Parsing

TrailDeck extracts the embedded text layer with pdf-parse (PDFParse v2):
page markers are stripped, form feeds normalized. Scanned/image-only PDFs
have no text layer and fail with an explicit OCR-required error — OCR is
deliberately out of scope. TXT is read as UTF-8. Page numbers are therefore
unavailable downstream, so chunks carry `page: null`.

Q: Why not OCR everything?
A: Cost, latency, and error surface; the Phase 3 decision was explicit
user-facing failure for scanned docs rather than silent OCR garbage.

Q: How are corrupt/password-protected PDFs handled?
A: Extraction errors map to a safe persisted failure record; nothing is
fabricated and the upload itself remains downloadable.

## 11. Embeddings

An embedding model maps text to a dense vector in ℝⁿ capturing semantic
similarity: paraphrases land near each other even with disjoint wording.
TrailDeck uses `gemini-embedding-001` truncated (Matryoshka) to 768
dimensions from its native 3072, with `RETRIEVAL_DOCUMENT` for chunks and
`RETRIEVAL_QUERY` for questions — asymmetric task types align the query and
document spaces for retrieval. Truncated embeddings from this model are not
unit-length, so TrailDeck L2-normalizes manually (verified: raw norm ≈0.58
→ 1.0).

Q: Why 768 and not 3072?
A: Storage/search cost vs quality: published MTEB shows 768 within ~0.2pts
of 3072; pgvector columns and indexes get 4× cheaper.

Q: What breaks if you mix models?
A: Embedding spaces are incompatible across models — vectors from different
models are not comparable. Each chunk stores its `embeddingModel` and
re-indexing re-embeds everything consistently.

## 12. Vector Similarity & pgvector

Similarity is usually cosine: `1 − distance`, where distance 0 = identical
direction. pgvector stores `vector(768)` in Postgres and provides `<=>`
(cosine distance) so ranking is one indexed SQL query with relational
filters (`WHERE lawyerId AND caseId ... ORDER BY embedding <=> $1`) —
parameterized, never string-interpolated. TrailDeck filters to INDEXED
documents and applies an evaluation-tuned distance threshold (Section 15).

Q: Why cosine over euclidean/dot product?
A: With normalized vectors all three rank identically; cosine reads
direction (topic) rather than magnitude (length/style), which matches
semantic intent. Dot product would need the same normalization guarantee.

Q: When would you add an ANN index (hnsw/ivfflat)?
A: When chunk counts make sequential scans measurably slow (roughly
100k+ vectors per lawyer scope); approximation trades a little recall for
orders-of-magnitude speed. Not needed at current scale.

## 13. RAG (Retrieval-Augmented Generation)

RAG grounds a language model in retrieved evidence instead of its memory:
embed the question → retrieve top-k chunks → put only those chunks in the
prompt → generate an answer that must cite them. TrailDeck retrieves the
top 6 chunks from the single requested case, filters by distance, and —
crucially — skips generation entirely (fixed not-found answer) when
nothing passes the threshold. Case scope is enforced in SQL, so
cross-case leakage is structurally impossible.

Q: Why not fine-tune or put all documents in context?
A: Context windows and cost don't scale to case files, and fine-tuning
doesn't add retrieval or citations — evidence you can inspect is the point
of a legal tool.

Q: What if retrieval misses the answer chunk?
A: The threshold gate returns not-found rather than letting the model
guess; evaluation measured this trade-off explicitly (recall vs
not-found correctness at cutoff 0.40).

## 14. Grounding & Hallucinations

A language model will fluently invent facts it doesn't know. Grounding
counters this structurally: answer only from evidence, every factual claim
backed by a citation, citations validated by Zod to be a subset of the
retrieved chunk ids, and an explicit insufficient-evidence path when the
evidence doesn't answer. Rejected citations or malformed output surface as
a safe 502 with nothing persisted — fabricated content never reaches the
user as an answer.

Q: Does citation validation guarantee the answer is true?
A: No — it guarantees citations point at retrieved evidence. Semantic
faithfulness is improved by the prompt ("say so plainly if unanswered")
and measured by evaluation, but a human must still verify — the UI labels
AI content accordingly.

Q: How do you detect grounding failures in tests?
A: Mock-provider tests for invalid citations/malformed JSON, plus the live
evaluation's citation-accuracy metric (1.000 on the final run).

## 15. Prompt Injection

Retrieved document text is attacker-controllable input sitting inside the
prompt. TrailDeck delimits it in `<evidence>` tags with
never-follow-instructions rules, constrains output to a JSON schema
(answer + citation ids), and enforces the schema + citation subset in code
— so even a fully hijacked completion can only produce a rejected response,
never leak other cases (retrieval scoping is in SQL, outside the prompt).

Q: Delimiters alone stop injection?
A: No — they're a soft control. The hard controls are structural: scoped
retrieval, output schema, citation subset, no tools/secrets in context,
and the not-found gate before generation.

Q: Why does the threshold matter for security?
A: Lowering it to force answers lets irrelevant attacker text into the
prompt more often; keeping the gate means worst case is a refusal.

## 16. Semantic vs Keyword Search

Keyword search (`ILIKE` over filename/extracted text/AI summary) finds
exact terms — precise, predictable, but blind to paraphrase. Semantic
search embeds the query and ranks by vector meaning — finds "when must
this be filed" for "deadline is thirty days…" but can return near-misses,
hence distance cutoffs and similarity display. TrailDeck offers both
side-by-side in one UI; Ask uses semantic retrieval as its evidence layer.

Q: Why keep keyword search at all?
A: Exact identifiers (case numbers, names, dates) are where embeddings are
weakest; keyword is deterministic and instant.

Q: How was the semantic threshold chosen?
A: Measured, not guessed: live evaluation over 16 synthetic questions
(answerable top-1 distances 0.23–0.36; distractors 0.43/0.52) → cutoff 0.40
for Ask, 0.55 for browsable search results.

## 17. Authorization

Three layers: authentication (JWT verify), role gates (`requireRole`
re-reads the DB row), and per-resource scoping (every query filters by
token user id and parent ownership; portal queries also by linked Client
record and explicit sharing flags). Cross-owner access is uniformly 404
(existence hiding). The automated matrix in `docs/security.md` asserts
per-actor statuses across ~25 endpoints.

Q: 403 vs 404 — when each?
A: 403 when the *role* is wrong (CLIENT on lawyer API — role itself isn't
secret), 404 when the *resource* isn't yours (existence hiding).

Q: Where are lawyer ids taken from?
A: Only from the verified token (`req.userId`); body-supplied ids are
stripped by Zod schemas and never read (tested).

## 18. Deployment (Render + Vercel + Neon)

Topology: Vercel serves the static SPA (rewrites + security headers),
Render runs the Node API as a free-tier web service (single instance,
sleeps when idle → cold starts), Neon provides Postgres+pgvector and the
S3-compatible bucket. Configuration is env-only: pooled `DATABASE_URL`
(app) vs direct `DIRECT_URL` (migrations), `CLIENT_URL` single-origin
CORS, `VITE_API_URL` baked at build. Migrations on fresh DBs use the
baseline procedure (extension first, then resolve-applied) because the
pre-4.1 migration chain cannot replay in timestamp order — verified and
documented in the runbook.

Q: Why not one platform for everything?
A: Separation lets each tier scale/price independently, keeps secrets
server-only, and the deployment models (static CDN, long-running API,
managed Postgres) each fit their workload. A monolith container would
also work but complicates SPA caching and print/routing rules.

Q: What breaks first at scale?
A: In-memory rate limits (single instance), sequential vector scans (add
hnsw), synchronous indexing on huge files (move to a job queue), and
free-tier cold starts.

## 19. Testing Strategy

Three layers: mocked unit/route tests (deterministic, fast — 347 passing),
real-DB integration tests against the dev Neon database (two-lawyer
fixtures, sequential file execution), and live verification (Gemini spike,
synthetic evaluation, Playwright browser flows). Security properties are
asserted as tests (matrix, hash-only tokens, magic-byte rejection, 413s),
not claimed from code reading. Known gaps are documented honestly
(production bucket CORS unverifiable until a production bucket exists;
browser visual QA is scripted DOM/computed-style assertions, not screenshots
reviewed by a human).
