# TrailDeck Demo Script (8–10 minutes)

Rehearsal-grade script for the deployed application (local rehearsal
2026-12-14 passed; production rehearsal pending deployment approval).
All data is the synthetic seed (`server/scripts/seed-demo-dataset.js`,
gated by `SEED_DEMO_DATASET=true`): demo lawyer, lawyer B, two clients,
four cases (`DEMO-1001`…`DEMO-2001`), three indexed text documents, one
failing scanned-style PDF, hearings, chat history, one invited client.

Demo logins: lawyer = seeded demo lawyer email; lawyer B =
`demo-lawyer-b@traildeck.local` (same seeded password); portal client =
Rohan Kapoor via the invitation generated in step 10 (or the link printed
by the seed run). Never use real credentials/documents in this demo.

## Script

| # | Time | Action (exact clicks) | Say / expect |
|---|---|---|---|
| 1 | 0:00 | Sign in as demo lawyer on the login page. Land on Dashboard. | "This is the lawyer workspace: counts are live from the database." Point at active/completed split. |
| 2 | 1:00 | Dashboard: Upcoming hearings panel; scroll to Recent AI activity and Potentially missing. | Counts, next hearing (Case management, 15 Mar 2027), one seeded AI answer, flagged cases. |
| 3 | 1:45 | Open case `DEMO-1001` from Recent cases. Scroll: Documents → Expected documents → Ask → Hearings → Timeline → Case intelligence. | One case containing everything: indexed docs, timeline (creation → uploads → extracted dates → hearings), `NOT_INDEXED` example is the scanned PDF on DEMO-1002 if asked. |
| 4 | 3:15 | In Documents, upload a small `.txt` ("Create a test note…"). Use the upload control, pick a prepared synthetic `.txt`. Wait for "processed" + **Indexed**. | Upload goes browser→storage directly; server verifies bytes, extracts, auto-indexes. Then rotate back to the pre-seeded agreement for the next steps. |
| 5 | 4:15 | Ask panel: type **"Within how many days must the equipment be delivered after signing?"** → Ask. | Answer: forty-five days, with a clickable citation to `services-agreement.txt`. Click the citation — lands on the document. |
| 6 | 5:00 | Ask: **"What is the supplier's current stock price today?"** | Fixed/insufficient-evidence answer, no fabricated price, no generation guess. "The system would rather refuse than invent." |
| 7 | 5:45 | Top nav **Documents** → toggle **Semantic** → search **"delayed payments"**. | Payment-notice and agreement passages ranked with % match — meaning-based, not keyword (try rewording live). Navigate via result → case/document. |
| 8 | 6:30 | Open case `DEMO-1002` (Property). Expected documents panel. | Agreement present (scanned lease, extraction failed — retry shows safe recovery/failure), Identity + Evidence flagged: *"Potentially missing document based on configured expectations."* Click **Acknowledge** on one to show dismissal; undo it. Stress: organizational aid, not legal advice. |
| 9 | 7:15 | Case header → **Case report** → **Print report** (or Ctrl+P). | Print preview: clean pages, provenance badges (user-entered / extracted-verify / AI), no navigation chrome. |
| 10 | 8:00 | Clients → Rohan Kapoor → **Invite to Portal** → Copy link. Sign out → open link → set password → **Accept invitation**. | Lands in the restricted portal: My Cases shows only his case, scheduled hearing, no shared documents until the lawyer shares one (share `payment-notice.txt` first as lawyer if you want the download beat — or state it and show the empty state). |
| 11 | 9:00 | Sign out; sign in as **Lawyer B**; open DEMO-1001 URL directly. | "Case not found" — B cannot see A's data by URL, search, or API (uniform 404). Dashboard shows only B's own DEMO-2001. |

Close: architecture in one breath (React → Express → Neon/Postgres +
pgvector + private storage; Gemini only for summaries/answers/embeddings;
invitations hash-only; every query lawyer-scoped).

## Fallback plan

- **Cold starts (Render free):** wake the backend 2 minutes before thedemo by opening `/health`; keep the dashboard tab alive. If Ask times out
  while cold, retry once — the question is not persisted on provider
  errors, so nothing duplicates.
- **Network/Gemini quota:** switch to screenshots in `docs/demo/`
  (dashboard, ask-with-citations, report, portal) and narrate from them;
  semantic search/Ask beats degrade to the recorded behavior.
- **Login trouble:** the seeded demo lawyer email is printed by the seed
  script output; never improvise credentials live.
- **Upload path failures:** pre-seeded indexed documents already cover
  Ask/search; skip step 4's live upload and say storage verification was
  rehearsed (integration-tested).
- **Screen recording:** record locally with Playwright video or OBS during
  rehearsal; keep the file outside git if large (see `docs/demo/`).

## Rehearsal record (local, 2026-12-14)

Browser rehearsal against local dev servers + dev DB with the seeded
dataset: lawyer login → dashboard → case timeline → upload/process/index
→ Ask with citations → out-of-scope refusal → semantic search
"delayed payments" → missing-document acknowledgement → printable report
(print emulation) → portal invite/accept → lawyer-B isolation. Results in
the Phase 6.4 completion report; production rehearsal (×2) remains
pending deployment approval.
