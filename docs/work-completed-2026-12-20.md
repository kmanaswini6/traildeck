# TrailDeck — Work Completed (20 December 2026)

Summary of all development, redesign, and infrastructure work completed in this
session on top of branch `feat/basic-features-karan` (base commit `8458f41`).
Nothing has been committed or pushed.

## 1. Functional Client Portal (4 navigation modules)

Implemented a complete client portal integrated into TrailDeck, reusing the
existing CLIENT role, invite-only onboarding, APIs, and database models. No
schema changes.

- **Sidebar layout** — `PortalLayout.jsx` rebuilt on the lawyer `AppLayout`
  pattern: Dashboard, My Cases, Documents, Hearings, account card + logout.
- **Dashboard** (`/portal`) — welcome message with client name; overview cards
  for total cases, active cases, upcoming hearings, pending document
  requests; recent case updates; upcoming-hearings and pending-requests
  previews. Loading/empty/error/retry states included.
- **My Cases** (`/portal/cases`) — all cases for the logged-in client with
  title, case number, status, court, and advocate (lawyer) name. Case detail
  (`/portal/cases/:caseId`) shows hearings with status, shared documents with
  download, document requests, and a **client-safe timeline** (case opened,
  hearings, shared documents, requests — no extracted/AI content, no notes).
- **Documents** (`/portal/documents`) — all lawyer-shared documents across the
  client's cases with download; document-request upload flow with
  submission/approval/rejection tracking (reuses `PortalRequestsSection`).
- **Hearings** (`/portal/hearings`) — upcoming and previous hearings with
  date/time, court, purpose, and status (list view, grouped).
- **Backend** (`server/src/routes/portal.js`) — new triple-scoped aggregate
  endpoints `GET /api/portal/dashboard`, `GET /api/portal/documents`,
  `GET /api/portal/hearings`; case select extended with lawyer *name only*;
  hearing `notes` and document `structured` content are never selected/sent.
  Lawyer functionality untouched.

## 2. Activity Calendar (lawyer + client dashboards)

- Shared `ActivityCalendar` component: month grid with prev/next/Today;
  days with activity get a light olive tint plus dot markers
  (burgundy = hearing, brass = task, olive = document request).
- Clicking a date shows that day's activities as single-line reminders
  (icon, time for hearings, title, court/case, status), each linking to its
  case; empty days show "No activities on this date."
- Data: `calendarEvents` added to `GET /api/dashboard` (hearings, open tasks
  by due date, open document requests) and `GET /api/portal/dashboard`
  (client hearings + pending request due dates). Tasks remain lawyer-only.

## 3. Lawyer Dashboard Redesign (demo-first, approved, then applied)

Created a standalone demo (`traildeck-dashboard-demo.html`, sample data) for
approval before touching the project, then rebuilt `DashboardPage.jsx`:

- Needs-attention strip first (overdue/due-today tasks, next hearing, failed
  documents) with an "All clear" state
- Slim one-line KPI strip replacing the large stat cards
- Cases panel with status filter chips (All/Open/In progress/Closed) + live
  search; each row shows a next-hearing chip and status badge
- Right column: activity calendar (stacked) + "Due today & overdue" agenda +
  upcoming hearings
- Recent documents and Potentially-missing-documents panels side-by-side
- Removed clutter: Shortcuts panel, separate AI-activity panel, workspace note

## 4. Case Page Redesign (demo-first, approved, then applied)

Created a standalone demo (`traildeck-case-demo.html`) for approval, then
rebuilt `CaseProfile.jsx`. Sidebar icons (Overview/Clients/Cases/Documents/
Tasks) were **not** changed.

- Header actions grouped: Case report · Edit · **⋯ More** (Delete case inside
  the menu, with outside-click close)
- Summary cards (next hearing, open tasks, pending requests, documents)
  that jump to the relevant tab; counts from existing hearings/tasks/
  document-request APIs
- Eight stacked panels replaced by **tabs**: Overview · Documents · Hearings ·
  Tasks · Requests · Ask Case · Timeline · Intelligence (with count badges).
  All existing section components are reused inside tabs and stay mounted, so
  source-document links, refresh flows, uploads, and delete confirmation are
  unchanged in behaviour
- Overview tab: case details, next hearing, due-soon tasks, and the
  potentially-missing-documents check

## 5. Website Logo / Branding

- Added `client/public/logo.svg` — a redrawn recreation of the supplied logo
  (gold scales of justice, cream outlined documents, burgundy bookmark/pans,
  gold rounded-square border on ink) in the TrailDeck palette
- Used in: lawyer sidebar, client portal sidebar, auth brand panel, landing
  header + footer, and the browser favicon (`client/index.html`)
- Note: the original `image.png` attachment was not saved anywhere readable
  on this machine; if the exact raster is dropped at
  `client/public/logo.png`, references can be swapped in seconds

## 6. Colour System Documentation

Documented the full palette (design tokens in `client/src/index.css`, v2
warm-editorial layer) mapped element-by-element: page/panel surfaces
(`#f6f2ea`, `#fffdf8`), ink text (`#272925`, `#171916`, `#64665e`), burgundy
primary (`#713b45`/`#572c34`), olive success/links (`#5f6a54`/`#edf0e4`),
brass focus/stat accents (`#ad8957`), status badge colours, calendar tints
and dots, sidebar, buttons, forms, timeline, empty/error states, auth and
landing pages.

## 7. Neon Production Database Setup (new project, verified)

- New independent Neon project on the default `production` branch;
  `server/.env` updated with pooled `DATABASE_URL` and direct `DIRECT_URL`
  (values never printed or committed)
- Baseline SQL applied to avoid historical migration conflicts (no historical
  migration files edited, no Prisma schema changes); pgvector enabled;
  all 8 original column comments preserved
- Verified after setup:
  - `prisma migrate status` — 11 migrations, schema up to date
  - Registered migrations: 11 total, 11 finished, 0 rolled back
  - 14 model tables (+ `_prisma_migrations`), `vector` extension present
  - Seed: 1 LAWYER ("Demo Lawyer"), 1 client, 1 case ("Demo Case", OPEN);
    documents/hearings/tasks = 0 in the basic seed
  - End-to-end login test: HTTP 200 as Demo Lawyer (LAWYER)
- Earlier local `.env` credentials had stopped authenticating against the old
  Neon project (P1000), which caused login 500s; this was diagnosed from
  `/ready` 503 + Prisma auth errors, without exposing any secret

## 8. Local Hosting & Day-to-Day Operations

- Website run locally many times during testing:
  frontend http://localhost:5173, backend http://localhost:5000
  (`npm.cmd run dev` in `client/` and `server/`; `npm.cmd` is needed because
  PowerShell blocks `npm.ps1`)
- Servers stopped/restarted on request; currently intended state can be
  re-verified with `/health` and `/ready`
- Public production hosting (Vercel + Render) is **not** live: no hosted URLs
  exist yet in the repo (only example placeholders in `docs/deployment.md`);
  deployment still needs the owner's Vercel/Render/Neon account actions per
  the runbook

## 9. Testing & Verification

- Server unit suite: **379/379 passed** (41 files), including new portal
  aggregate tests (isolation, no-notes/no-structured/no-`lawyerId` leakage,
  lawyer-token rejection) and dashboard/portal `calendarEvents` assertions
- Client: `oxlint` clean (all warnings fixed), production `vite build` passes
- Live checks: `/health` ok, `/ready` ready (after Neon re-setup), real demo
  lawyer login HTTP 200, frontend HTTP 200
- Integration suites (real DB) were **not** re-run in this session

## 10. Known Blockers / Pending

- **Malware scanner not configured:** client document uploads fail closed with
  `503 SCANNER_NOT_CONFIGURED` until `VIRUS_SCANNER_*` is installed/configured
  server-side (UI handles this gracefully) — pre-existing limitation
- **Production deployment pending:** Vercel/Render/Neon production resources
  and `v1.0` tag await explicit owner execution per `docs/deployment.md`
- **Not committed:** all changes in this document are uncommitted working-tree
  changes on `feat/basic-features-karan`; `maschema.prisma` is a pre-existing
  untracked file, untouched

## Files changed / added

Modified: `client/index.html`, `client/src/App.jsx`, `AppLayout.jsx`,
`AuthLayout.jsx`, `PortalLayout.jsx`, `PortalRequestsSection.jsx`,
`landing/LandingHeader.jsx`, `landing/LandingFooter.jsx`,
`client/src/index.css`, `pages/CaseProfile.jsx`, `pages/DashboardPage.jsx`,
`pages/PortalCasePage.jsx`, `pages/PortalCasesPage.jsx`,
`client/src/portalApi.js`, `server/src/routes/dashboard.js`,
`server/src/routes/dashboard.test.js`, `server/src/routes/portal.js`,
`server/src/routes/portal.test.js`.

Added: `client/public/logo.svg`, `client/src/components/ActivityCalendar.jsx`,
`client/src/pages/PortalDashboardPage.jsx`,
`client/src/pages/PortalDocumentsPage.jsx`,
`client/src/pages/PortalHearingsPage.jsx`, and this document.
Demo prototypes (outside the repo): `traildeck-dashboard-demo.html`,
`traildeck-case-demo.html` in the local Temp/opencode folder.
