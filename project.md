# CPSTL Inventory Management System — Project Documentation

**Client:** Ceylon Petroleum Storage Terminals Limited (CPSTL)
**Owner and operator:** Finance Department
**Stack:** React 19 + TypeScript + Tailwind CSS 4 · Node.js + Express 5 + TypeScript · MySQL 8
**Status:** First complete build (Dec 2026). All modules from the proposal are implemented and tested end to end against demo data. Business rules that CPSTL has not confirmed yet are configurable settings, not hard-coded.

For installation and demo logins, see [README.md](README.md).

---

## 1. Purpose

Finance needs one controlled system for stock counting across CPSTL's locations:
- 3 Plants/Branches at rollout.
- 11 Depots to be onboarded later, with no database changes.

The system replaces spreadsheet-based counting. It keeps the familiar CPSTL material-sheet layout (from `3045.XLS` / `HARD.XLS`) and adds:
- manual division of work into Counter assignments, in Rack & Bin order;
- scheduled activation and deadlines;
- recounts and discrepancy follow-up;
- Branch Manager approval of official stock adjustments;
- a complete, tamper-proof audit trail.

---

## 2. Repository layout

```
cpstl-ims/
├─ database/
│  └─ schema.sql            Tables, constraints, triggers, roles, permissions, default settings
├─ backend/                 REST API (Express + TypeScript)
│  ├─ .env                  DB credentials, JWT secret, ports (not committed)
│  └─ src/
│     ├─ index.ts           App bootstrap, route mounting, scheduler start, serves frontend/dist
│     ├─ config/env.ts      Environment loading
│     ├─ db/                pool.ts (query/transaction helpers) · setup.ts (runs schema) · seed.ts (demo data)
│     ├─ middleware/auth.ts JWT auth, permission checks, location scoping
│     ├─ services/
│     │  ├─ workflow.ts     ★ All counting business rules (sessions → assignments → counts → review → approval)
│     │  └─ scheduler.ts    Background jobs (activation, reminders, overdue, credential expiry)
│     ├─ routes/            auth · dashboard · locations · users · inventory · sessions · counter · reports · system
│     └─ utils/             audit + notifications · config · HTTP errors/validation · Excel/PDF (sheets.ts)
├─ frontend/                React app (Vite)
│  └─ src/
│     ├─ main.tsx           Router, route guards per permission
│     ├─ lib/               api client · auth context · formatters
│     ├─ components/        ui.tsx (design system) · charts.tsx · Layout.tsx (shell, nav, notifications) · workflow.tsx (assignment builder, dialogs)
│     └─ pages/             one file per screen; dashboards/ per role; counter/ = mobile Counter app
├─ README.md                Setup and run instructions
└─ project.md               This document
```

---

## 3. Architecture

```
 Browser (staff desktop / Counter phone)
        │  HTTPS, JSON, Bearer JWT
        ▼
 Express API ──► requirePerm(...) ──► routes ──► services/workflow.ts ──► MySQL 8
        │                                              │
        └── scheduler.ts (every 30 s) ─────────────────┘
```

- **Authentication:** username and password (bcrypt) issue a JWT.
  - Staff tokens last 10 hours.
  - A Counter's token never outlives their credential window.
  - Each request reloads the user, so a disabled or expired account is cut off immediately.
- **Authorization:** role-based permissions stored in the database and editable in the UI, plus a **location scope**.
  - Finance roles have `scope.all`.
  - Branch and Stock Managers only see their assigned locations.
  - The backend checks every protected operation; the frontend only hides what a user cannot do.
- **Transactions:** every state change in `workflow.ts` runs in one MySQL transaction with row locks, so partial updates cannot happen.
- **Audit:** each change writes an `audit_logs` row: who, action, record, summary, JSON details and IP. The username is stored as text, so Counter activity stays attributable after their account expires.
- **Notifications:** in-app only. Counters do not need email addresses.
- **Production:** `npm run build` in both folders, then `npm start` in `backend/`. The API also serves `frontend/dist`.

---

## 4. Users and roles

| Role | What they do in the system | Scope |
|---|---|---|
| **Head (System Administrator)** | Everything except counting: users, role permissions, settings, plants and stores, plus all Finance functions and approvals | All locations |
| **Finance Manager** | Runs sessions, assignments, recounts and discrepancies; issues Counter logins; **authorizes** Counter password resets; closes sessions | All locations |
| **Accountant** | Prepares sessions and assignments, verifies counts, requests recounts, resolves discrepancies or proposes adjustments, **requests** password resets | All locations |
| **Counter** (temporary) | Sees only their own active assignments and submits counts. Never sees book balances | Own assignments |
| **Branch Manager** | **Approves or rejects official stock adjustments** for their Plant/Branch; read access to counts, discrepancies and reports | Assigned locations |
| **Stock Manager** | Maintains material data and Rack & Bin positions (provisional until CPSTL confirms the role) | Assigned locations |

Permissions are stored per role in `role_permissions`. The Head edits them in **Users & roles → Roles & permissions**. Two guards always apply:
- The Head role always keeps user and role management, so nobody can be locked out.
- The Counter role may only ever hold `count.submit`.

---

## 5. Core workflow

```
1. Session        Finance creates a session for one location + selected stores          DRAFT
2. Materials      Finance picks stock records (filter by store / rack / search)          
                  → a record already in another open count is rejected
3. Assignments    Finance manually selects items (whole racks, Shift-click ranges)
                  → picks a Counter, start (now or scheduled) and deadline               ACTIVE
4. Counting       Counter signs in, counts each item (blind), saves drafts, submits
                  → each item becomes COUNTED (matches book) or DISCREPANCY
5. Review         Accountant verifies matches in bulk, or requests a recount              REVIEW
6. Recount        Assigned to a different Counter (original counter excluded)
7. Resolution     Each discrepancy is resolved by:
                    a) a recount that matches the book, or
                    b) accepting the book balance (written reason), or
                    c) proposing an adjustment → Branch Manager approves/rejects
8. Close          Allowed when every item is VERIFIED/ADJUSTED and no work is live       CLOSED
                  → records are released for future counts; all history stays
```

### Status models

| Object | Statuses |
|---|---|
| Session | `DRAFT → ACTIVE → REVIEW → CLOSED` (or `CANCELLED`). The system recalculates it automatically. |
| Assignment | `SCHEDULED → ACTIVE → SUBMITTED`; `ACTIVE → OVERDUE` after the deadline (extending the deadline reopens it); `CANCELLED` |
| Session item | `UNASSIGNED → ASSIGNED → COUNTED / DISCREPANCY → RECOUNT → … → VERIFIED / PENDING_APPROVAL → ADJUSTED` |
| Discrepancy | `OPEN → RECOUNT / PENDING_APPROVAL → RESOLVED` (resolution: `MATCHED_ON_RECOUNT`, `ACCEPT_BOOK`, `ADJUSTED`) |
| Approval | `PENDING → APPROVED / REJECTED` (a rejection sends the discrepancy back to `OPEN`) |
| Counter credential | `ACTIVE → EXPIRED / REVOKED / SUPERSEDED` (every validity window is kept) |

---

## 6. Business rules and where they are enforced

| Rule (proposal reference) | Enforcement |
|---|---|
| A stock record is identified by **material + store + rack/bin**, not Mat Code alone (§6) | `stock_records` unique key `(store_id, material_id, rack_bin)` |
| Mat Code keeps leading zeros and trailing letters (§6) | Stored as `VARCHAR`. Excel import reads it as text and exports force text cells |
| A record can't be in **two active stocktakes** at once (§6, §10) | `session_items.active_lock` is UNIQUE; it is cleared when the session closes or is cancelled |
| **No automatic division** or balancing (§9, §10) | Not implemented by design. The builder only warns when a selection splits a rack or forms separate blocks |
| Keep the **Rack & Bin order** (§6, §10) | `sort_order` from the source sheet is copied to `seq_no` and used in every list, assignment and export |
| Counters see **only their own assigned materials**, from the start time (§9) | `/counter/*` routes filter by `counter_id`; items are hidden while an assignment is `SCHEDULED` |
| **Blind count** | Book quantity is omitted from Counter responses (setting `blind_count`) |
| The **original Counter can't recount** their item (§5, §7) | Checked in `createAssignment` and in reassignment |
| Max count attempts **2 or 3** (§10) | Setting `max_count_attempts` (default 3), checked when a recount is requested |
| **Keep original counts** (§10) | `count_entries` has one row per attempt; database triggers block UPDATE and DELETE |
| A discrepancy stays **open until formally resolved** (§7) | Session close is blocked while any item is not `VERIFIED` or `ADJUSTED` (setting `close_requires_all_resolved`) |
| **Branch Manager approves** official adjustments (§4, §12) | `adjustment.approve`, location-scoped; the proposer can't approve their own |
| Counter password reset: **Accountant requests, FM/Head authorizes** (§5) | `credential_resets`; requester ≠ authorizer. An FM or Head can do a direct reset, which is recorded as self-authorized |
| **Temporary credentials**, no email required, history kept (§5, §11) | `counter_credentials` windows (max 31 days). The scheduler expires them and the account is kept |
| Audit history is never silently changed (§11) | `audit_logs` is append-only (database triggers) |
| Selected-item documents are **read-only** and separate from sessions (§8) | `/documents` only reads stock records. Each request is logged with its user, time, items and format |

---

## 7. Data model

Main tables (full definitions in [database/schema.sql](database/schema.sql)):

| Area | Tables |
|---|---|
| Organisation | `locations` (PLANT / BRANCH / DEPOT, status ACTIVE / ONBOARDING / INACTIVE; flat, **no Plant→Depot hierarchy assumed**), `stores` (SLoc per location) |
| Inventory | `materials` (Mat Code, description, unit), `stock_records` (store + material + rack/bin, Ser#, sort order, book balance, unit price) |
| Access | `roles`, `permissions`, `role_permissions`, `users`, `user_locations`, `counter_credentials`, `credential_resets` |
| Counting | `stock_count_sessions`, `session_stores`, `session_items` (snapshot of the book quantity), `count_assignments`, `assignment_items` (Counter's editable draft), `count_entries` (official, immutable) |
| Review | `recount_requests`, `discrepancies` (generated `difference` and `value_difference` columns), `approvals` |
| Support | `notifications`, `audit_logs`, `document_requests`, `document_request_items`, `system_config` |

**Mapping to the CPSTL 12-column sheet:**

| Sheet column | Source |
|---|---|
| Ser#, Rack & Bin, Book Balance, Unit Price | `stock_records` |
| Mat Code, Description, Unit | `materials` |
| Plant | `locations.location_code` |
| SLoc | `stores.sloc_code` |
| 1st Count, 2nd Count | `count_entries` attempts 1 and 2 (or 3) |
| Short | computed as book − count |

---

## 8. Modules (proposal §7) → implementation

| # | Module | Screens / endpoints |
|---|---|---|
| 1 | Dashboard | Role-specific dashboards (`/dashboard/summary`) |
| 2 | Organization & location | Plants & stores page (`/locations`, `/stores`) |
| 3 | User management | Users & roles → Staff accounts (`/users`) |
| 4 | Roles & permissions | Users & roles → permission matrix (`/roles`) |
| 5 | Inventory & material | Material list, Excel import and export, add/edit records (`/stock-records`) |
| 6 | Stock-count sessions | Stock counts list and session workspace (`/sessions`) |
| 7 | Counter assignments | Session → Assignments tab, Assignments page (`/assignments`) |
| 8 | Scheduled assignments | Start “now” or at a scheduled time; scheduler activates automatically |
| 9 | Physical counting | Counter app `/count` (focus and list modes, autosave) |
| 10 | Recounts | Session → Review and Recounts tabs (`/recounts`) |
| 11 | Discrepancies | Discrepancies page, Review tab (`/discrepancies`) |
| 12 | Verification & approval | Review queue (`/review/verify`), Approvals page (`/approvals`) |
| 13 | Reports & analytics | Reports page: 9 reports, each exportable to Excel and PDF (`/reports`) |
| 14 | Notifications | Bell menu in both app shells (`/notifications`) |
| 15 | Audit & activity | Audit trail page (`/audit`) |
| 16 | Counter credentials | Counters page (`/counters`, `/credential-resets`) |
| 17 | System configuration | System settings page (`/config`) |
| — | Selected-item documents (§8) | Material list selection → Generate document, Item documents page (`/documents`) |

### Reports
1. Session progress & completion
2. Counter assignments & deadlines
3. Overdue & incomplete assignments
4. Discrepancies (open and resolved)
5. Recount & verification history
6. Stock adjustment approvals
7. Plant / Store summary
8. Counter activity
9. Audit trail

Every report has filters and can be exported to Excel or PDF; each export is audited.

---

## 9. API reference

All routes are under `/api`. Everything except `/auth/login` requires `Authorization: Bearer <token>`.

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/login` · `GET /auth/me` · `POST /auth/change-password` |
| Dashboard | `GET /dashboard/summary` |
| Locations | `GET/POST /locations` · `PUT /locations/:id` · `GET/POST /stores` · `PUT /stores/:id` |
| Users & roles | `GET/POST /users` · `PUT /users/:id` · `POST /users/:id/reset-password` · `GET /roles` · `PUT /roles/:id/permissions` |
| Counters | `GET/POST /counters` · `POST /counters/:id/credentials` (extend/re-issue) · `POST /counters/:id/revoke` · `GET /counters/:id/history` · `POST /counters/:id/reset-password` |
| Resets | `GET/POST /credential-resets` · `POST /credential-resets/:id/decide` |
| Inventory | `GET/POST /stock-records` · `PUT /stock-records/:id` · `GET /stock-records/racks` · `POST /stock-records/import` (preview/commit) · `GET /stock-records/export` |
| Documents | `GET/POST /documents` · `GET /documents/:id/download` |
| Sessions | `GET/POST /sessions` · `GET/PUT /sessions/:id` · `POST /sessions/:id/close` · `POST /sessions/:id/cancel` · `GET /sessions/:id/items` · `GET /sessions/:id/candidates` · `POST /sessions/:id/items` · `POST /sessions/:id/items/remove` · `GET /sessions/:id/sheet` · `GET /session-items/:id/history` |
| Assignments | `POST /sessions/:id/assignments` · `GET /assignments` · `PUT /assignments/:id` · `POST /assignments/:id/activate` · `POST /assignments/:id/cancel` |
| Counter app | `GET /counter/assignments` · `GET /counter/assignments/:id` · `PUT /counter/assignments/:id/items/:itemId` · `POST /counter/assignments/:id/submit` |
| Review | `POST /review/verify` · `GET/POST /recounts` · `POST /recounts/:id/cancel` · `GET /discrepancies` · `POST /discrepancies/:id/resolve` · `GET /approvals` · `POST /approvals/:id/decide` |
| Reports | `GET /reports` · `GET /reports/:key?format=json\|xlsx\|pdf` |
| System | `GET /notifications` · `POST /notifications/:id/read` · `POST /notifications/read-all` · `GET /audit` · `GET /config` · `PUT /config/:key` |

Errors return `{ error, details? }` with standard status codes:

| Code | Meaning |
|---|---|
| 400 | Validation failed |
| 401 | Not signed in or session expired |
| 403 | Missing permission or outside scope |
| 404 | Not found |
| 409 | Business-rule conflict |

---

## 10. Configurable settings

Change these in **System settings** (Head only); every change is audited.

| Key | Default | Meaning |
|---|---|---|
| `max_count_attempts` | 3 | 1st count + recounts per item (2 or 3) |
| `counter_default_validity_hours` | 12 | Default Counter login window |
| `deadline_reminder_minutes` | 60 | When to remind a Counter before the deadline |
| `variance_tolerance_pct` | 0 | Variance % still treated as a match |
| `close_requires_all_resolved` | true | Session can close only when every item is finalised |
| `blind_count` | true | Hide book balance from Counters |
| `organization_name` | CPSTL | Printed on PDF documents |

Environment variables (in `backend/.env`):

| Variable | Purpose |
|---|---|
| `PORT` | API port |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | MySQL connection |
| `JWT_SECRET` | Token signing key |
| `JWT_EXPIRES_HOURS` | Staff token lifetime |
| `CORS_ORIGIN` | Allowed frontend origin |
| `SCHEDULER_INTERVAL_SECONDS` | How often background jobs run |

---

## 11. Frontend design notes

- **Visual identity:** petroleum-navy sidebar with an amber flame mark and a light working area. One shared component set lives in `components/ui.tsx`.
- **Status badges** always pair an icon with a label, never colour alone.
- **Charts** (`components/charts.tsx`) use a colourblind-validated palette and have hover tooltips and legends.
- **Counter app:** mobile-first with large touch targets, one item at a time with the Rack & Bin location shown prominently. Saves on each step, shows a login-expiry warning, and has a sticky submit bar.
- **Large lists** (1,000+ items): server-side paging; the builder loads up to 5,000 session items; Shift-click range selection and whole-rack selection.

---

## 12. Testing done

- **API:** each role signed in, and location scoping and Counter isolation were checked.
  - Rules tested: original Counter blocked from recount, cross-session conflict detected, proposer can't approve, session close blocked while work is open.
  - The audit log and count-result triggers rejected UPDATE/DELETE directly in MySQL.
  - All 9 reports, PDF/Excel exports, an Excel import round-trip and document generation were run.
- **UI:** every role's dashboard and the key screens were rendered in Microsoft Edge (headless).
- **End to end:** a Counter signed in through the UI, counted and submitted an assignment, and Finance review totals updated correctly.
- **Builds:** both projects type-check and build cleanly.

**Not yet done:**
- Automated test suite (the proposal plans Postman testing first, with automated tests added during development).
- Load testing beyond the seeded ~560 records.
- User acceptance testing with Finance.

---

## 13. Open items requiring CPSTL confirmation (proposal §17)

| Item | Current handling |
|---|---|
| Stock Manager responsibilities | Provisional permissions; editable in the role matrix |
| Max count attempts (2 or 3) | Setting, default 3 |
| When a session can close, and who resolves discrepancies | Setting plus the `session.close` and `discrepancy.resolve` permissions |
| Plant ↔ Depot relationship | Locations are flat; a hierarchy can be added later without breaking existing data |
| Source of book balances and master data | Excel import (preview → commit); records inside an open count are protected |
| SAP integration | Not assumed; the import/export layer is the integration point |
| Official report and approval templates | PDF layout follows the 12-column sheet with signature lines; adjust after review |
| Hosting, backup and retention | To agree with CPSTL IT. The application never deletes count or audit history |

## 14. Suggested next steps

1. Run `npm run db:reset`, then walk through the workflow with Finance using the demo accounts.
2. Confirm the open items above and adjust settings and permissions.
3. Import the real `3045.XLS` / `HARD.XLS` after creating the matching Plants and SLoc stores.
4. Add a Postman collection and automated API tests for `workflow.ts`.
5. Agree hosting and backup with CPSTL IT, then use HTTPS and a strong `JWT_SECRET` in production.
