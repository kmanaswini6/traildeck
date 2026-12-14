# Phase 4 Evaluation — RAG + Semantic Search (Task 4.8)

Repeatable evaluation of retrieval, grounding, and citation behavior over a
synthetic dataset, plus the Phase 4 security review. Reproduce with:

```powershell
cd server
node scripts/evaluate-rag.js                # retrieval + live generation
node scripts/evaluate-rag.js --no-generate # retrieval metrics only
```

The script creates one throwaway case with four synthetic documents in the
configured **development** database, indexes them through the real pipeline
(real Gemini embeddings), runs 16 questions, prints a JSON report, and
deletes everything it created. No real client documents are used.

## Dataset

Four synthetic documents (~2 chunks each): services contract, office lease,
employment handbook, patent filing memo. Sixteen questions:

- **10 answerable** — expected source document known (deadline, rent, late
  fee, deposit, probation, non-compete, priority deadline, etc.).
- **3 unanswerable** — stock price, vacation days (fact absent; nearest
  chunk covers sick leave), football championship.
- **3 ambiguous** — broadly worded questions acceptable from several docs.

## Results (final run, threshold = max cosine distance 0.40)

| Metric | Result |
|---|---|
| Retrieval hit rate (expected doc in relevant set) | **1.000** (10/10) |
| Top-1 correct source | **1.000** (10/10) |
| Ambiguous acceptable-source rate | **1.000** (3/3) |
| Citation accuracy (answerable + ambiguous, generated) | **1.000** (13/13) |
| Grounding rate (≥1 validated citation) | **1.000** |
| Provider errors | **0** |
| Not-found correctness (retrieval threshold only) | **0.667** (2/3) |
| Embedding latency | ~0.4–0.7 s per query |
| Generation latency | ~0.5–1.6 s per answer |

Distance observations that drove tuning: answerable top-1 distances ranged
0.23–0.36; unanswerable nearest distances were 0.32 (vacation — fact absent
from a closely related document), 0.43 (stock price), and 0.52 (sports).
The initial threshold 0.45 (from the 4.2 spike) was lowered to **0.40**,
which sits between the highest answerable top-1 (0.36) and the stock-price
distractor (0.43). The vacation case (0.32) is inseparable from answerable
distances on this corpus; it is handled gracefully at generation time — the
model answers that the evidence does not state the entitlement, with no
citations, and the API returns that as a not-found-style answer instead of
fabricating a number. Lowering the threshold below ~0.36 would start
rejecting genuinely answerable questions, so 0.40 is kept. Semantic search
uses a wider 0.55 cutoff because it ranks browsable results rather than
gating an answer.

Generation latency and metrics above are from the final evaluation run on
2026-12-13 against the live Gemini API (`gemini-embedding-001` embeddings,
`gemini-3.5-flash-lite` generation). Two provider bugs were found and fixed
during evaluation: message-shape normalization in `GeminiProvider`
(`{role, content}` → SDK Parts) and the retired default model
`gemini-2.5-flash` (404 for new users) → `gemini-3.5-flash-lite`.

## Security review (Phase 4 surface)

- **Cross-lawyer / cross-case isolation:** Ask, history, indexing, and
  semantic search all filter by the authenticated lawyer (`lawyerId` from
  the JWT, re-verified against the DB by `requireRole`); case-question
  routes additionally require the case to belong to the lawyer and the
  document to the case. Cross-lawyer and cross-case access return the same
  uniform 404. Covered by unit + integration tests (HTTP-level, real DB).
- **Document ownership:** retrieval joins `Document` and requires
  `indexStatus = 'INDEXED'`; chunks carry denormalized `lawyerId`/`caseId`
  stamped from the document's case at index time, never from request input.
  A failed re-index retains old chunks but retrieval excludes FAILED
  documents.
- **Prompt injection:** retrieved content and the question are delimited as
  untrusted data in the prompt with explicit never-follow-instructions
  rules; answers must cite retrieved chunk ids (Zod-validated, subset
  enforced) and must not present legal advice.
- **Citation validation:** Zod schema (answer length, citation count/UUID
  shape), subset check against the retrieved set, dedupe; insufficient-
  evidence answers must explicitly state the gap to pass with no citations.
- **Sensitive information in logs:** questions, answers, document contents,
  embedding values, and provider error text are never logged; provider
  failures map to fixed safe messages/codes.
- **API validation & rate limiting:** Zod validation on ask/search inputs;
  `aiRateLimiter` on Ask, `processingRateLimiter` on indexing,
  `searchRateLimiter` on semantic search; semantic search additionally
  requires a configured embedding provider or returns a graceful 503.
- **Failure handling & consistency:** atomic indexing claim prevents
  concurrent duplicate work; chunk replacement + `INDEXED` flip happen in
  one transaction after all embeddings succeed; provider/DB failures leave
  prior chunks intact and persist only safe `{code, message}` errors.
- **No secrets in client bundle:** Gemini keys are server-only; the client
  bundle contains no credential material (verified by scan in 4.1/4.2).

## Production deployment — requires owner approval (not done)

1. Create the production Neon project + bucket and set Render/Vercel env
   per `docs/deployment.md` (add `GEMINI_API_KEY` deliberately this time —
   RAG features are inert without it — plus optional `GEMINI_EMBEDDING_MODEL`
   and threshold overrides).
2. Fresh databases: runbook Step 3 baseline now includes `DocumentChunk`,
   `ChatMessage`, `Hearing`, `MissingDocumentDismissal`, `ClientInvite`,
   and the `vector` extension step; record all **10** migrations as
   applied via `migrate resolve --applied`.
3. Existing databases: `prisma migrate deploy` applies
   `20261217120000_add_document_chunks`, `20261218120000_add_chat_messages`,
   `20261219120000_add_hearings`,
   `20261220120000_add_missing_document_dismissals`, and
   `20261221120000_add_client_portal`.
4. Deploy backend to Render and frontend to Vercel; run the smoke tests in
   `docs/deployment.md` Step 7 plus one Ask + one semantic search against a
   synthetic uploaded document.
5. Monitor first-week provider quota: auto-indexing spends embedding quota
   per processed document.
