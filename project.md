# CPSTL Inventory Management System: how it works

- **Client:** Ceylon Petroleum Storage Terminals Limited (CPSTL)
- **Run by:** the Finance Department
- **Built with:** React 19, TypeScript and Tailwind CSS 4 on the front; Node.js, Express 5 and TypeScript on the back; MySQL 8 for data
- **Status (December 2026):** every module in the proposal is built and has been tried end to end with demo data. Rules that CPSTL hasn't confirmed yet are settings rather than hard-coded.

Setup steps and the first sign-in are in [README.md](README.md).

## Contents

- [Why we built it](#why-we-built-it)
- [Code layout](#code-layout)
- [How the pieces talk](#how-the-pieces-talk)
- [Who uses it](#who-uses-it)
- [The counting process](#the-counting-process)
- [The rules, and where they're enforced](#the-rules-and-where-theyre-enforced)
- [Data](#data)
- [Modules in the proposal and where to find them](#modules-in-the-proposal-7-and-where-to-find-them)
- [API](#api)
- [Settings](#settings)
- [Notes on the frontend](#notes-on-the-frontend)
- [What's been tested](#whats-been-tested)
- [Waiting on CPSTL](#waiting-on-cpstl-proposal-17)
- [Next steps](#next-steps)

## Why we built it

Finance counts stock across CPSTL's locations: 3 Plants/Branches now, with 11 Depots to be added later. Depots will need new data, not database changes. Until now this was done in spreadsheets.

The system keeps the material-sheet layout everyone already knows (the one in `3045.XLS` and `HARD.XLS`) and adds what the spreadsheets couldn't do well:

- dividing the work between Counters by hand or evenly with one click, in walking order (Rack & Bin, then material number)
- scheduled start times and deadlines
- recounts, and following up on differences until they're settled
- Branch Manager approval before a book balance changes
- an activity log that nobody can edit

## Code layout

```text
cpstl-ims/
├─ database/
│  ├─ schema.sql            tables, constraints, triggers, roles, permissions, default settings
│  └─ migrations/           future numbered changes for databases that already exist
├─ backend/                 the REST API
│  ├─ .env                  database login, JWT secret, port (not in Git)
│  └─ src/
│     ├─ index.ts           starts the app, mounts the routes, starts the scheduler, serves frontend/dist
│     ├─ config/env.ts      reads the environment
│     ├─ db/                pool.ts (queries and transactions), setup.ts, migrate.ts
│     ├─ middleware/auth.ts login tokens, permission checks, branch limits
│     ├─ services/
│     │  ├─ workflow.ts     the counting rules: stock counts, assignments, counts, checking, approval
│     │  └─ scheduler.ts    background jobs: starting assignments, reminders, overdue, expiring logins
│     ├─ routes/            auth, dashboard, locations, users, inventory, sessions, counter, reports, system
│     └─ utils/             activity log and notifications, settings, errors and validation, Excel and PDF
├─ frontend/                the web app (Vite)
│  └─ src/
│     ├─ main.tsx           routes, and which permission each page needs
│     ├─ lib/               API client, login state, number and date formatting
│     ├─ components/        shared UI (ui.tsx), layout, charts, the planning wizard, Check counts, workflow windows
│     └─ pages/             one file per screen; dashboards/ per role; counter/ is the Counter's phone app
├─ README.md                setup and running
└─ project.md               this file
```

Styling follows one rule: global styles live in `frontend/src/index.css`, each component has its own `.css` file next to it, and inline styles are only used for values that change at runtime.

## How the pieces talk

```text
 Browser (office PC, or a Counter's phone)
        │  HTTPS, JSON, Bearer token
        ▼
 Express API ──► permission check ──► route ──► services/workflow.ts ──► MySQL 8
        │                                              │
        └── scheduler.ts (every 30 s) ─────────────────┘
```

- **Signing in.** A username and password (hashed with bcrypt) gets you a token. Staff tokens last 10 hours; a Counter's token never lasts longer than their login window. The user is reloaded on every request, so a disabled or expired account stops working straight away.
- **What you can do.** Each role has a set of permissions, stored in the database and editable on the Roles page. On top of that comes branch access: the Head and Finance Manager see every location, while Accountants, Branch Managers and Stock Managers see only the branches they're linked to. The backend checks every action itself; the frontend just hides what you can't use.
- **Transactions.** Every change in `workflow.ts` runs inside one MySQL transaction with row locks, so a half-finished update can't happen.
- **Activity log.** Every change adds a row to `audit_logs`: who, what, which record, a summary, details and the IP address. The username is stored as text, so a Counter's work can still be traced after their login expires.
- **Notifications** appear inside the app only. Counters don't need email addresses.
- **Production.** Run `npm run build` in both folders, then `npm start` in `backend/`. The API serves the built frontend too.

## Who uses it

| Role | What they do | Which branches |
|---|---|---|
| Head (System Administrator) | Staff accounts, roles and permissions, settings, branches and stores, plus everything Finance can do | All |
| Finance Manager | Plans stock counts, divides work between Counters, handles recounts and differences, gives out Counter logins, approves Counter password resets, closes stock counts | All |
| Accountant | Prepares stock counts and assignments, checks counts, asks for recounts, decides on differences or proposes a book balance change, asks for Counter password resets | Only the ones they're linked to |
| Counter (temporary) | Sees their own assignments and enters counts. Never sees the book balance | Their own assignments |
| Branch Manager | Approves or rejects book balance changes, uploads their stores' material lists, can read counts, differences and reports | Their branch |
| Stock Manager | Uploads each store's material list from Excel and keeps material records and Rack & Bin positions up to date | Their branch |

Material lists can be uploaded by the Head, Finance Manager, Branch Managers and Stock Managers (the `material.import` permission). Accountants can't upload.

Permissions per role are in `role_permissions`, and the Head changes them on the Roles & permissions page. Two things can't be changed there: the Head always keeps staff and role management, so nobody gets locked out, and Counters can only ever have `count.submit`.

## The counting process

```text
1. Plan          Choose the branch, the Accountant, the stores and the start and finish.   DRAFT
2. Materials     Pick stock records by store, rack or search. A record that's already
                 in another open count is refused.
3. Assignments   Divide the materials by hand (whole racks, Shift-click ranges) or evenly
                 in walking order, and give each part to a Counter with a start (now or
                 later) and a deadline.                                                   ACTIVE
4. Counting      The Counter signs in on their phone, counts each item without seeing
                 the book balance, saves as they go and submits. Each item ends up
                 COUNTED (matches the book) or DISCREPANCY.
5. Check counts  The Accountant confirms matching counts in bulk, or sends some for a
                 recount as a spot check.                                                REVIEW
6. Recount       Goes to a different Counter; whoever counted it first is excluded.
7. Settle        Each difference is settled one of three ways:
                   a) a recount matches the book,
                   b) the book balance is kept, with a written reason, or
                   c) a change to the book balance is proposed and a Branch Manager
                      approves or rejects it.
8. Close         Allowed once every item is confirmed or adjusted and nothing is still
                 being counted. The records are freed for future counts; the history
                 stays.                                                                  CLOSED
```

### Statuses

| Thing | Statuses |
|---|---|
| Stock count | `DRAFT → ACTIVE → REVIEW → CLOSED`, or `CANCELLED`. The system works this out itself. |
| Assignment | `SCHEDULED → ACTIVE → SUBMITTED`. `ACTIVE` becomes `OVERDUE` after the deadline; moving the deadline reopens it. Can be `CANCELLED`. |
| Item in a count | `UNASSIGNED → ASSIGNED → COUNTED or DISCREPANCY → RECOUNT → ... → VERIFIED, or PENDING_APPROVAL → ADJUSTED` |
| Difference | `OPEN → RECOUNT or PENDING_APPROVAL → RESOLVED`, settled as `MATCHED_ON_RECOUNT`, `ACCEPT_BOOK` or `ADJUSTED` |
| Approval | `PENDING → APPROVED or REJECTED`. A rejection reopens the difference. |
| Counter login | `ACTIVE → EXPIRED, REVOKED or SUPERSEDED`. Every login window is kept. |

## The rules, and where they're enforced

| Rule (section of the proposal) | How |
|---|---|
| A stock record is material + store + Rack & Bin, not the Mat Code on its own (§6) | Unique key on `stock_records (store_id, material_id, rack_bin)` |
| Mat Codes keep leading zeros and trailing letters (§6) | Stored as `VARCHAR`. Excel import reads them as text and exports write text cells |
| A record can't be in two open counts at once (§6, §10) | `session_items.active_lock` is unique and is cleared when the count closes or is cancelled |
| Automatic division (§9, §10) | "Divide evenly" splits the list into equal consecutive blocks in walking order. Building assignments by hand is still there, and it warns when a selection splits a rack |
| Keep the Rack & Bin order (§6, §10) | The sheet's `sort_order` is copied to `seq_no` and used in every list, assignment and export |
| Counters see only their own materials, and only from the start time (§9) | The `/counter` routes filter by Counter; items stay hidden while an assignment is `SCHEDULED` |
| Blind counting | The book quantity is left out of everything a Counter receives (setting `blind_count`) |
| The first Counter can't recount their own item (§5, §7) | Checked when an assignment is created or changed |
| At most 2 or 3 attempts (§10) | Setting `max_count_attempts` (3 by default), checked when a recount is asked for |
| Original counts are kept (§10) | `count_entries` has a row per attempt, and database triggers block updates and deletes |
| A difference stays open until it's properly settled (§7) | A count can't close while any item isn't `VERIFIED` or `ADJUSTED` (setting `close_requires_all_resolved`) |
| A Branch Manager approves book balance changes (§4, §12) | Permission `adjustment.approve`, limited to their branch. The person who proposed it can't approve it |
| Counter password resets: an Accountant asks, the Finance Manager or Head approves (§5) | `credential_resets`, where asker and approver must differ. A Finance Manager or Head can also reset directly, which is logged as approved by themselves |
| Temporary Counter logins with no email and a full history (§5, §11) | `counter_credentials` windows of up to 31 days. The scheduler expires them; the account itself is kept |
| The activity log can't be quietly changed (§11) | `audit_logs` only accepts new rows (database triggers) |
| Item documents are read-only and separate from stock counts (§8) | `/documents` only reads stock records, and each request is logged with who, when, which items and the format |

## Data

The whole database is in [database/schema.sql](database/schema.sql): tables, roles, permissions, settings and the System Administrator account, with no demo data. Databases that already exist are brought up to date with the numbered files in `database/migrations/` (`npm run db:migrate`).

| Area | Tables |
|---|---|
| Organisation | `locations` (PLANT, BRANCH or DEPOT; ACTIVE, ONBOARDING or INACTIVE; flat, with no Plant-to-Depot link assumed), `stores` (the SLocs of each location) |
| Materials | `materials` (Mat Code, description, unit), `stock_records` (store + material + Rack & Bin, Ser#, sort order, book balance, unit price) |
| People and access | `roles`, `permissions`, `role_permissions`, `users`, `user_locations` (who works at which branch), `counter_credentials`, `credential_resets` |
| Counting | `stock_count_sessions`, `session_stores`, `session_items` (with a copy of the book quantity at the time), `count_assignments`, `assignment_items` (the Counter's draft), `count_entries` (the official counts, never changed) |
| Checking | `recount_requests`, `discrepancies` (with calculated `difference` and `value_difference`), `approvals` |
| Other | `notifications`, `audit_logs`, `document_requests`, `document_request_items`, `system_config` |

How the CPSTL 12-column sheet maps onto the tables:

| Sheet column | Comes from |
|---|---|
| Ser#, Rack & Bin, Book Balance, Unit Price | `stock_records` |
| Mat Code, Description, Unit | `materials` |
| Plant | `locations.location_code` |
| SLoc | `stores.sloc_code` |
| 1st Count, 2nd Count | `count_entries`, attempts 1 and 2 (or 3) |
| Short | book minus count, worked out when needed |

## Modules in the proposal (§7) and where to find them

| # | Module | In the app |
|---|---|---|
| 1 | Dashboard | A dashboard per role (`/dashboard/summary`) |
| 2 | Organisation and locations | Branches & stores (`/locations`, `/stores`) |
| 3 | User management | Staff accounts (`/users`) |
| 4 | Roles and permissions | Roles & permissions (`/roles`) |
| 5 | Inventory and materials | Material list: by branch and store, opens as a spreadsheet, Excel upload and download (`/stock-records`) |
| 6 | Stock counts | Stock counts list and each count's page, planned with a step-by-step wizard (`/sessions`) |
| 7 | Counter assignments | The Assignments tab of a count, and the Counter assignments page (`/assignments`) |
| 8 | Scheduled assignments | Start now or at a set time; the scheduler starts them |
| 9 | Counting | The Counter's phone app at `/count` (one item at a time or the whole list, saves as you go) |
| 10 | Recounts | "Count it again" in Check counts and Discrepancies, and the Recounts tab (`/recounts`) |
| 11 | Differences | Discrepancies page (`/discrepancies`) |
| 12 | Checking and approval | Check counts (`/review/verify`) and Approvals (`/approvals`) |
| 13 | Reports | Reports page: 9 reports, each opens in a window with filters and downloads as Excel or PDF (`/reports`) |
| 14 | Notifications | The bell, and the Notifications page (`/notifications`) |
| 15 | Activity log | Activity log page (`/audit`) |
| 16 | Counter logins | Counter logins page (`/counters`, `/credential-resets`) |
| 17 | Settings | Settings page (`/config`) |
| | Item documents (§8) | Pick materials in the list and generate a document; Item documents page (`/documents`) |

The 9 reports:

1. Stock count progress
2. Counter assignments
3. Late counting
4. Counter performance
5. Differences found
6. Count history
7. Stock adjustments
8. Store summary
9. Activity log

Each can be filtered and downloaded as Excel or PDF, and every download is logged.

## API

Everything is under `/api`. Apart from `/auth/login`, every call needs `Authorization: Bearer <token>`.

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/login`, `GET /auth/me`, `POST /auth/change-password` |
| Dashboard | `GET /dashboard/summary` |
| Locations | `GET/POST /locations`, `PUT /locations/:id`, `GET/POST /stores`, `PUT /stores/:id` |
| Staff and roles | `GET/POST /users`, `PUT /users/:id`, `POST /users/:id/reset-password`, `GET /roles`, `PUT /roles/:id/permissions`, `GET /default-password` |
| Counters | `GET/POST /counters`, `POST /counters/:id/credentials` (extend or reissue), `POST /counters/:id/revoke`, `GET /counters/:id/history`, `POST /counters/:id/reset-password` |
| Password resets | `GET/POST /credential-resets`, `POST /credential-resets/:id/decide` |
| Materials | `GET/POST /stock-records`, `PUT /stock-records/:id`, `GET /stock-records/racks`, `POST /stock-records/import` (preview, then commit), `GET /stock-records/export` |
| Documents | `GET/POST /documents`, `GET /documents/:id/download` |
| Stock counts | `GET/POST /sessions`, `GET/PUT /sessions/:id`, `POST /sessions/:id/close`, `POST /sessions/:id/cancel`, `GET /sessions/:id/items`, `GET /sessions/:id/candidates`, `POST /sessions/:id/items`, `POST /sessions/:id/items/remove`, `GET /sessions/:id/sheet`, `GET /session-items/:id/history`, `GET /accountants/availability` |
| Assignments | `POST /sessions/:id/assignments`, `POST /sessions/:id/assignments/split`, `GET /assignments`, `PUT /assignments/:id`, `POST /assignments/:id/activate`, `POST /assignments/:id/cancel` |
| Counter app | `GET /counter/assignments`, `GET /counter/assignments/:id`, `PUT /counter/assignments/:id/items/:itemId`, `POST /counter/assignments/:id/submit` |
| Checking | `POST /review/verify`, `GET/POST /recounts`, `POST /recounts/:id/cancel`, `GET /discrepancies`, `POST /discrepancies/:id/resolve`, `GET /approvals`, `POST /approvals/:id/decide` |
| Reports | `GET /reports`, `GET /reports/:key?format=json`, `xlsx` or `pdf` |
| System | `GET /notifications`, `POST /notifications/:id/read`, `POST /notifications/read-all`, `GET /audit`, `GET /config`, `PUT /config/:key` |

Errors come back as `{ error, details? }`:

| Code | Meaning |
|---|---|
| 400 | Something in the request isn't valid |
| 401 | Not signed in, or the login has expired |
| 403 | No permission, or outside your branches |
| 404 | Not found |
| 409 | Breaks a business rule |

## Settings

The Head changes these on the Settings page, and every change is logged.

| Key | Default | What it does |
|---|---|---|
| `max_count_attempts` | 3 | First count plus recounts allowed per item (2 or 3) |
| `counter_default_validity_hours` | 12 | How long a new Counter login lasts by default |
| `deadline_reminder_minutes` | 60 | How long before a deadline the Counter is reminded |
| `variance_tolerance_pct` | 0 | Difference (in %) still treated as a match |
| `close_requires_all_resolved` | true | A count can only close when every item is settled |
| `blind_count` | true | Hide the book balance from Counters |
| `organization_name` | Ceylon Petroleum Storage Terminals Limited | Printed on PDF documents |
| `default_password` | Cpstl@2027 | Starting password for new accounts and password resets |

The environment variables in `backend/.env` are listed in the README.

## Notes on the frontend

- The look is light with CPSTL red for the sidebar header, the active menu item and the main buttons. Shared building blocks are in `components/ui.tsx`.
- Status labels always have words, never colour alone.
- Charts (`components/charts.tsx`) use a palette that works for colour-blind users, with tooltips and legends.
- The Counter app is built for phones first: big buttons, one item at a time with the Rack & Bin shown large, saving as you go, a warning before the login expires, and the main buttons fixed at the bottom of the screen.
- Big lists (over 1,000 items) are paged on the server. The assignment builder loads up to 5,000 items and supports Shift-click ranges and whole racks.
- Pages that need a decision use pop-up windows (reports, deciding on a difference, uploading a list), so you don't lose your place.

## What's been tested

- **API:** signing in as every role, branch limits, and Counters only seeing their own work. Also: the first Counter is blocked from a recount, a record can't be in two counts, the proposer can't approve, and a count can't close with work still open. Updating or deleting the activity log or a count directly in MySQL is refused.
- **Reports and files:** all 9 reports, the PDF and Excel downloads, an Excel upload and download round trip, and item documents.
- **Screens:** every role's dashboard and the main pages, checked in Microsoft Edge on desktop and phone sizes.
- **End to end:** a Counter signed in, counted and submitted, and the totals updated for Finance.
- **Builds:** both projects type-check and build without errors.

Not done yet:

- An automated test suite. The proposal plans Postman tests first, with automated tests added during development.
- Load testing with full-size material lists.
- User acceptance testing with Finance.

## Waiting on CPSTL (proposal §17)

| Question | What the system does for now |
|---|---|
| Stock Manager responsibilities | Uploads store material lists and keeps material records and Rack & Bin positions up to date; anything else can be switched on in the Roles page |
| 2 or 3 count attempts | A setting, 3 by default |
| When a count can close, and who settles differences | A setting, plus the `session.close` and `discrepancy.resolve` permissions |
| How Plants and Depots relate | Locations are flat; a hierarchy can be added later without breaking the data |
| Where book balances and material data come from | Excel upload (preview, then confirm); records inside an open count are protected |
| SAP | Not assumed; the Excel upload and download is where a link would go |
| Official report and approval templates | PDFs follow the 12-column sheet with signature lines; to adjust after review |
| Hosting, backups and how long to keep data | To agree with CPSTL IT. The system never deletes count history or the activity log by itself |

## Next steps

1. Build a fresh database (`npm run db:setup`), set up a test branch and walk through a full count with Finance.
2. Settle the open questions above and adjust settings and permissions to match.
3. Create the real Plants and SLoc stores, then upload the real `3045.XLS` and `HARD.XLS`.
4. Add a Postman collection and automated tests for `workflow.ts`.
5. Agree hosting and backups with CPSTL IT, and use HTTPS and a strong `JWT_SECRET` in production.
