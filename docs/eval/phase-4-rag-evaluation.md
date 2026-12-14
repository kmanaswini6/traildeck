# Phase 4 RAG Evaluation Evidence

Canonical detailed record: `docs/phase-4-evaluation.md` (dataset design,
per-question behavior, security review, production steps). This directory
collects the repeatable evidence artifacts.

## Repeatable evaluation

```powershell
cd server
node scripts/evaluate-rag.js                 # retrieval + live generation
node scripts/evaluate-rag.js --no-generate   # retrieval metrics only
```

Synthetic dataset: 4 documents (contract, lease, employment handbook,
patent memo; invented facts only), 16 questions (10 answerable,
3 unanswerable, 3 ambiguous). The script indexes through the real pipeline
against the development database and deletes everything it creates.

## Final measured results (2026-12-13, live Gemini)

| Metric | Value |
|---|---|
| Retrieval hit rate (expected doc retrieved) | 1.000 |
| Top-1 correct source | 1.000 |
| Citation accuracy | 1.000 |
| Grounding rate | 1.000 |
| Provider errors | 0 |
| Ambiguous acceptable-source rate | 1.000 |
| Not-found correctness (threshold only) | 0.667 (2/3; third handled gracefully at generation) |

Threshold conclusion: cosine-distance cutoff **0.40** (answerable top-1
distances 0.23–0.36; distractors at 0.43/0.52; one borderline at 0.32
handled by the insufficient-evidence path). Initial 0.45 was lowered on
this evidence; going below ~0.36 would reject answerable questions.

## Spike evidence (Task 4.2, live)

`node scripts/spike-embeddings.js --apply` on six synthetic sentences:
model `gemini-embedding-001`, 768 dims observed, raw norms ≈0.58 →
L2-normalized ≈1.0, relevant cosine distances 0.179/0.209 vs unrelated
0.347+, latencies ~0.4–0.7s per call, temporary table dropped.
