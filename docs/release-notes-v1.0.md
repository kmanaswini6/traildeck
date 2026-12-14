# TrailDeck v1.0 Release Notes (prepared 2026-12-14 — NOT YET TAGGED)

Tag `v1.0` will be created only after production deployment approval and
smoke tests pass. This document is the prepared release record.

## Highlights

- **Phase 1–3 foundation:** lawyer auth (JWT/bcrypt), clients & cases CRUD,
  direct-to-storage document uploads, PDF/TXT extraction, heuristic
  structured facts, AI summaries, case intelligence, keyword search.
- **Phase 4 RAG:** deterministic chunking + Gemini embeddings
  (`gemini-embedding-001`, 768-d, pgvector), case-scoped grounded Ask with
  validated citations and a tuned not-found threshold (live evaluation:
  retrieval hit/top-1 1.000, citation accuracy 1.000), cross-case semantic
  search.
- **Phase 5:** hearings CRUD, unified case timeline, lawyer dashboard with
  potentially-missing-document indicators (deterministic, dismissible),
  printable case report.
- **Phase 6:** invite-only client portal (hash-stored one-time tokens,
  lawyer-controlled per-document sharing), security hardening
  (authorization matrix test suite, rate limits, audits — 0 vulnerabilities),
  complete documentation and viva preparation.

## Verification at freeze candidate

- Ordinary backend suite: **353/353**
- Integration suite (real dev DB): **89/89**
- Client lint + production build: **PASS**
- Live Gemini spike + RAG evaluation + browser E2E (portal flow): **PASS**
- Migrations: 10 total, dev up to date; production pending approval

## Known limitations

See `docs/security.md` and README "Limitations": sessionStorage JWTs,
single-instance in-memory rate limits, Gemini free-tier data-use terms,
no OCR, manual orphan-upload sweeper, no ANN vector index yet.

## Deployment status

Production deployment **pending owner approval** — exact execution steps
in `docs/deployment.md` ("Phase 6.4 final execution checklist"). No
production resources, migrations, or deployments have been executed.
