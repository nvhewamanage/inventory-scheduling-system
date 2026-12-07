# CPSTL Inventory Management System

Finance-led inventory counting and control for Ceylon Petroleum Storage Terminals Limited.
React + TypeScript + Tailwind (frontend) · Node.js + Express + TypeScript (backend) · MySQL 8.

```
database/schema.sql   tables, constraints, integrity triggers, roles/permissions, settings
backend/              REST API, business rules, scheduler, Excel/PDF import & export
frontend/             role-based web app (staff dashboards + mobile Counter app)
```

## First-time setup

1. **Database credentials** – edit `backend/.env` and set `DB_PASSWORD` (and `DB_USER` if not `root`).
2. **Install**
   ```
   cd backend  && npm install
   cd ../frontend && npm install
   ```
3. **Create the database and demo data** (drops and recreates `cpstl_ims`):
   ```
   cd backend
   npm run db:reset        # = db:setup (schema) + db:seed (demo data)
   ```
   Use `npm run db:setup` alone for an empty database with only roles, permissions and settings.

   **Updating an existing database:** run `npm run db:migrate` (in `backend/`). It applies new files from
   `database/migrations/` once each and never removes data. Safe to run repeatedly.
4. **Run** (two terminals)
   ```
   cd backend  && npm run dev     # API on http://localhost:4000
   cd frontend && npm run dev     # app on http://localhost:5173
   ```

Production: `npm run build` in both folders, then `npm start` in `backend` — the API also serves `frontend/dist`.

## Demo accounts (seed data)

| Role | Username | Password |
|---|---|---|
| Head (System Administrator) | `head` | `Cpstl@2026` |
| Finance Manager | `fm.dilani` | `Cpstl@2026` |
| Accountant | `acc.kasun`, `acc.tharushi` | `Cpstl@2026` |
| Branch Manager (Plant 3021 / 3045 / 3050) | `bm.nimali`, `bm.ruwan`, `bm.chaminda` | `Cpstl@2026` |
| Stock Manager (Plant 3021) | `sm.lahiru` | `Cpstl@2026` |
| Counter (temporary) | `counter_001` … `counter_005` | `Count@2026` |

The seed drives the real workflow: one closed session (Plant 3045), one in progress with overdue,
scheduled, recount and pending-approval work (Plant 3021), and one draft (Plant 3050).

## Business rules enforced by the backend

- **Finance-owned workflow**: sessions → manual material selection → Counter assignments → counts → review → close.
- **No automatic division**: Finance selects materials manually; the UI warns when a selection splits a rack.
- **Rack & Bin order preserved** from the source sheet (`sort_order`) in every list, assignment and export.
- **One open stocktake per stock record**: `session_items.active_lock` is UNIQUE (released on close/cancel).
- **Stock record = material + store + rack/bin**; the same Mat Code may exist in many places. Mat Codes are stored as text (leading zeros/letters kept).
- **Blind counting**: Counters never see book balances (setting `blind_count`).
- **Recounts** can never go to a Counter who already counted that item; the attempt limit is configurable (2 or 3, `max_count_attempts`).
- **Immutable history**: `count_entries` and `audit_logs` reject UPDATE/DELETE at database level.
- **Discrepancies** stay open until resolved by recount match, accepting book balance (with reason), or an **approved stock adjustment**.
- **Branch Manager approval** for official adjustments; the proposer cannot approve their own (separation of duties).
- **Temporary Counter credentials**: validity windows, auto-expiry, history retained; password resets requested by an Accountant and authorized by the Finance Manager or Head.
- **Scheduler** (every 30 s): activates scheduled assignments, sends deadline reminders, flags overdue work, expires Counter logins.
- **Selected-item documents** (PDF/XLSX) are read-only and independent of sessions.

## Items CPSTL still has to confirm (configurable today)

Stock Manager permissions (editable in *Users & roles → Roles & permissions*), max count attempts,
session-closing rule, variance tolerance, Plant/Depot relationship (locations are flat), import source
for book balances, and SAP integration (not assumed).
