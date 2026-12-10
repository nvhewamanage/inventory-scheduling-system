# CPSTL Inventory Management System

Stock counting and inventory control for Ceylon Petroleum Storage Terminals Limited, run by the Finance Department.

The project has three parts:

- `frontend/`: the web app (React 19, TypeScript, Tailwind CSS 4, Vite)
- `backend/`: the REST API (Node.js, Express 5, TypeScript)
- `database/`: the MySQL 8 schema, migrations and demo data

This file explains how to get it running. For how the system works (roles, workflow, data model, API), read [project.md](project.md).

## Contents

1. [What you need first](#what-you-need-first)
2. [Getting the code](#getting-the-code)
3. [Setting up backend/.env](#setting-up-backendenv)
4. [Installing packages](#installing-packages)
5. [Checking MySQL is running](#checking-mysql-is-running)
6. [Creating the database](#creating-the-database)
7. [Running it](#running-it) and the [demo accounts](#demo-accounts)
8. [When something goes wrong](#when-something-goes-wrong)
9. [Building for production](#building-for-production)
10. [Where things are](#where-things-are)
11. [Rules the backend enforces](#rules-the-backend-enforces)
12. [Still to be confirmed by CPSTL](#still-to-be-confirmed-by-cpstl)

## What you need first

- **Node.js 20.19 or newer.** We use 22 LTS. Older versions fail during `npm install` or when Vite starts. Download it from https://nodejs.org.
- **MySQL Server 8.0 or newer**, installed and running. On Windows, use MySQL Installer from https://dev.mysql.com/downloads/installer/ and pick MySQL Server. Write down the root password you choose; you'll need it in a minute.
- **Git**, to clone the repository.
- Internet access while installing. npm downloads packages from npmjs.com, and the Excel library (SheetJS) comes from cdn.sheetjs.com.

MySQL Workbench is handy for looking at the data, but it isn't required.

Use MySQL 8, not MariaDB or the MySQL that ships with XAMPP. The schema relies on generated columns, CHECK constraints and triggers that use `SIGNAL`, and we haven't tested it on MariaDB.

To check your versions:

```bash
node -v           # should be v20.19.0 or higher
npm -v
mysql --version   # only works if the MySQL client is on your PATH
```

## Getting the code

```bash
git clone https://github.com/nvhewamanage/inventory-scheduling-system.git
cd inventory-scheduling-system
```

## Setting up backend/.env

The `.env` file holds passwords, so it isn't in Git. Each computer makes its own copy from the example file.

On Windows (PowerShell):

```powershell
cd backend
Copy-Item .env.example .env
```

On macOS or Linux:

```bash
cd backend
cp .env.example .env
```

Open `backend/.env` and fill in at least these two:

```ini
DB_PASSWORD=your-mysql-root-password
JWT_SECRET=paste-a-long-random-string-here
```

This prints a good random value for `JWT_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

The other settings usually work as they are:

| Setting | Default | What it's for |
|---|---|---|
| `PORT` | `4000` | Port the API listens on |
| `DB_HOST` | `localhost` | Where MySQL is running |
| `DB_PORT` | `3306` | MySQL's port. Change it if yours is different, e.g. `3307` |
| `DB_USER` | `root` | MySQL user. It needs rights to create a database the first time |
| `DB_PASSWORD` | empty | That user's password. You have to set this one |
| `DB_NAME` | `cpstl_ims` | Name of the database the scripts create and use |
| `DB_SSL` | `false` | Turn on to encrypt the connection when MySQL is on another computer |
| `DB_SSL_CA` | none | Path (from `backend/`) to the MySQL server's CA certificate, used with `DB_SSL=true` |
| `DB_SSL_VERIFY` | `true` | Set to `false` only for a self-signed certificate on a network you trust |
| `DB_ALLOW_PUBLIC_KEY_RETRIEVAL` | automatic | Lets MySQL 8 send its sign-in key. It's on for `localhost` without TLS and off otherwise. Leave it empty unless you have a reason |
| `JWT_SECRET` | placeholder | Key used to sign login tokens. Change it |
| `JWT_EXPIRES_HOURS` | `10` | How long a staff login lasts |
| `CORS_ORIGIN` | `http://localhost:5173` | Address of the frontend during development |
| `SCHEDULER_INTERVAL_SECONDS` | `30` | How often background jobs run (starting assignments, reminders, expiring logins) |

## Installing packages

The backend and frontend each have their own `package.json`, so run `npm install` in both:

```bash
cd backend
npm install

cd ../frontend
npm install
```

Nothing needs to be installed globally. TypeScript, tsx, Vite and the rest come in with these commands.

The main backend packages are express, mysql2, bcryptjs, jsonwebtoken, zod, multer, xlsx (SheetJS), pdfkit, helmet, cors, morgan and dotenv. The frontend uses react, react-router-dom, @tanstack/react-query, lucide-react, clsx, Vite and Tailwind.

## Checking MySQL is running

The backend connects to `DB_HOST:DB_PORT` from `.env`. If MySQL isn't running you'll see `ECONNREFUSED 127.0.0.1:3306`.

On Windows, open Services (`Win + R`, then `services.msc`) and check that MySQL80 (or similar) says Running. Or from PowerShell:

```powershell
Get-Service MySQL*        # shows the service and whether it's running
Start-Service MySQL80     # needs PowerShell opened as Administrator
```

On macOS with Homebrew: `brew services start mysql`. On Linux: `sudo systemctl start mysql`.

If you have the MySQL client, this is a quick test:

```bash
mysql -u root -p -e "SELECT VERSION();"
```

## Creating the database

From the `backend` folder, run one of these:

```bash
npm run db:demo     # the shared demo database (database/seed.sql)
npm run db:reset    # demo data generated fresh, dated from today
```

Both create the `cpstl_ims` database with its tables, roles, permissions and settings, and then load demo data. You don't need the MySQL command-line client; the scripts use the details in `.env`.

`database/seed.sql` is a snapshot of our shared demo database, so everyone sees the same locations, stores, 560 stock records, users and history. You can also load it by hand into a database built from `schema.sql`:

```bash
mysql -u root -p cpstl_ims < database/seed.sql
```

The snapshot keeps its original dates. As time passes its Counter logins expire and open assignments go overdue. Use `db:reset` when you want demo data that starts today.

All the database commands (run them in `backend/`):

| Command | What it does |
|---|---|
| `npm run db:demo` | Builds the database and loads `database/seed.sql`. Deletes everything already in `cpstl_ims`. |
| `npm run db:reset` | Builds the database and generates new demo data. Deletes everything already in `cpstl_ims`. |
| `npm run db:setup` | Builds an empty database (just roles, permissions and settings). Also deletes existing data. |
| `npm run db:seed` | Loads demo data into a database you've just set up. |
| `npm run db:migrate` | Updates an existing database after you pull new code. Each file in `database/migrations/` runs once. It never deletes data and is safe to run any time. |

After a `git pull`, run `npm run db:migrate`. Don't use `db:reset` or `db:demo` on a database whose data you want to keep.

## Running it

You need two terminals:

```bash
# terminal 1
cd backend
npm run dev     # API on http://localhost:4000, restarts when you change code

# terminal 2
cd frontend
npm run dev     # app on http://localhost:5173
```

Open http://localhost:5173 and sign in with one of the demo accounts below. The frontend passes every `/api` request on to the backend at port 4000, so both have to be running.

When the backend is fine it just prints `CPSTL IMS API listening on http://localhost:4000` with no red errors. http://localhost:4000/api/health should show `{"ok":true,...}`.

### Demo accounts

These are created by `db:demo` and `db:reset`.

| Role | Username | Password |
|---|---|---|
| Head (System Administrator) | `head` | `Cpstl@2026` |
| Finance Manager | `fm.dilani` | `Cpstl@2026` |
| Accountant | `acc.kasun` (3021, 3045), `acc.tharushi` (3045, 3050) | `Cpstl@2026` |
| Branch Manager | `bm.nimali` (3021), `bm.ruwan` (3045), `bm.chaminda` (3050) | `Cpstl@2026` |
| Stock Manager | `sm.lahiru` (3021) | `Cpstl@2026` |
| Counter (temporary) | `counter_001` to `counter_005` | `Count@2026` |

The demo data has one closed stock count at Plant 3045, one in progress at Plant 3021 (with overdue, scheduled, recount and approval work in it) and one draft at Plant 3050. Change or remove these accounts before the system is used for real.

New accounts and password resets start with a default password, `Cpstl@2027`, and the person is asked to pick their own when they first sign in. The Head can change the default under Settings, then Passwords & logins.

## When something goes wrong

Find the message you see, then follow the fix under it.

### `[scheduler] Error: connect ECONNREFUSED 127.0.0.1:3306`

**Why:** MySQL isn't installed, isn't running, or is on a different port. The API still says "listening", but every database call fails.

**Fix:** Start MySQL (see above). If it's on another port or computer, set `DB_HOST` and `DB_PORT` in `backend/.env`, then restart `npm run dev`.

### `ER_ACCESS_DENIED_ERROR` or `Access denied for user 'root'@'localhost'`

**Why:** `DB_USER` or `DB_PASSWORD` is wrong.

**Fix:** Fix them in `backend/.env`. The password doesn't need quotes.

### `caching_sha2_password, which needs the server's RSA public key` or `PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED`

**Why:** MySQL 8 wants to send its sign-in key, usually the first time after MySQL restarts. The app only allows that automatically when `DB_HOST` is `localhost` or `127.0.0.1`.

**Fix:** On the same computer, use `DB_HOST=localhost`. For MySQL on another computer, set `DB_SSL=true` (and `DB_SSL_CA` if you have the certificate). As a last resort on a trusted network, set `DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true`.

### `ER_BAD_DB_ERROR` or `Unknown database 'cpstl_ims'`

**Why:** The database hasn't been created.

**Fix:** Run `npm run db:reset` (or `db:setup`) in `backend/`.

### `Missing environment variable JWT_SECRET`

**Why:** There's no `backend/.env`.

**Fix:** Copy `.env.example` to `.env` as described above.

### `Unknown column 'scheduled_start_at'` or similar

**Why:** Your database is older than the code.

**Fix:** Run `npm run db:migrate` in `backend/`.

### `EADDRINUSE: address already in use :::4000`

**Why:** Another backend is already using port 4000.

**Fix:** Close it, or change `PORT` in `.env` and start the frontend with `API_URL=http://localhost:<port>`.

### `npm install` fails on `xlsx` or `cdn.sheetjs.com`

**Why:** A firewall or proxy is blocking the SheetJS CDN.

**Fix:** Allow `cdn.sheetjs.com`, or set npm's proxy with `npm config set proxy ...`.

### npm complains about the Node version, or Vite won't start

**Why:** Node.js is older than 20.19.

**Fix:** Install Node 22 LTS, delete `node_modules` and run `npm install` again.

### The sign-in page says "Internal server error"

**Why:** The backend isn't running or can't reach MySQL.

**Fix:** The real error is in the backend terminal; look it up in this table.

### "Incorrect username or password" with a demo account

**Why:** The demo data wasn't loaded.

**Fix:** Run `npm run db:demo`. This replaces all data.

## Building for production

```bash
cd frontend && npm run build     # creates frontend/dist
cd ../backend && npm run build   # compiles the API to backend/dist
npm start                        # serves the API and the built frontend on PORT (4000 by default)
```

Then open `http://<server>:4000`. For a real deployment, use a strong `JWT_SECRET`, a separate MySQL user instead of `root`, HTTPS in front of the app, and regular MySQL backups.

## Where things are

```text
database/schema.sql          tables, constraints, triggers, roles, permissions, settings
database/migrations/         changes for existing databases (npm run db:migrate)
database/seed.sql            shared demo data (npm run db:demo)
backend/src/services/        the counting rules (workflow.ts) and background jobs (scheduler.ts)
backend/src/routes/          API endpoints
backend/.env.example         template for backend/.env
frontend/src/pages/          one file per screen; dashboards/ per role, counter/ is the Counter's phone app
frontend/src/components/     shared pieces: ui.tsx, the layout, charts and the workflow windows
project.md                   how the system works
```

## Rules the backend enforces

- Finance runs every stock count: create it, pick the materials, give parts to Counters, check the counts, close it.
- Nothing is divided automatically. Finance picks the materials for each Counter by hand; the screen only warns when a selection splits a rack.
- Lists, assignments and exports keep the Rack & Bin order of the original sheet.
- A stock record (material + store + Rack & Bin) can be in only one open count at a time. Mat Codes are stored as text, so leading zeros and letters survive.
- Counters never see the book balance.
- A recount always goes to a different Counter. The number of attempts is a setting (2 or 3).
- Entered counts and the activity log can't be changed or deleted.
- A difference stays open until a recount matches, someone keeps the book balance and gives a reason, or a Branch Manager approves a change to the book balance. Whoever proposes a change can't approve it.
- Accountants, Branch Managers and Stock Managers only see the branches they're linked to under Staff accounts. A stock count's Accountant has to be linked to its branch.
- Material lists (Excel) are uploaded by Stock Managers and Branch Managers for their own stores, and by the Head and Finance Manager. Accountants don't upload.
- Counter logins are temporary. They expire on their own and their history is kept. An Accountant asks for a password reset and the Finance Manager or Head approves it.
- Every 30 seconds a background job starts scheduled assignments, sends deadline reminders, marks late work as overdue and expires Counter logins.

## Still to be confirmed by CPSTL

These are settings for now, so they can change without code changes: the maximum number of count attempts, when a stock count may close, the variance tolerance, how Plants and Depots relate (locations are flat today), where book balances come from, and whether to connect to SAP (not assumed).
