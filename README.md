# Asia Pacific University MUN Club — Operations & Scoreboard Tracker

A production, buildless HTML/CSS/JavaScript web application tailored for the **Asia Pacific University Model United Nations (APU MUN) Club**, backed live by **Supabase (PostgreSQL + Auth + Storage + Realtime + Edge Functions)** and ready for **GitHub Pages**.

## Key Features

### 1. Strict 3-Tier Club Hierarchy & Department Isolation
1. **Admin / Board (`admin_board`)**
   - Full visibility across **all departments**.
   - Can **create, edit, and remove departments** (with safe member/task reassignment if populated).
   - Views the **full club scoreboard** (points and strikes across all departments).
   - **Manually** awards/deducts points or issues/clears strikes for any other member.
   - Creates member accounts with unique `APUMUN-XXXXXX` IDs & passwords (instant confirmed login via the `admin-members` Edge Function), resets member passwords, deactivates/bans accounts, runs quarterly archive & resets, and exports full club CSV / JSON / Excel databases.
2. **Department Heads (`dept_head`)**
   - Strictly isolated to **their own department only** (enforced by PostgreSQL Row-Level Security + `BEFORE UPDATE` database triggers).
   - Views own-department scoreboard, assigns department tasks, verifies submitted evidence (**Approve / Reject**), and **manually** gives points or strikes to own-department members (never self, never Admin/Board, never other departments).
3. **Normal Members (`member`)**
   - Views only tasks assigned to them.
   - Updates task status (`Not Started` -> `In Progress` -> `Submitted`, and rework from `Rejected`) with **link** or **file** evidence (up to 10 MB in private Supabase Storage).
   - Views their own weekly contribution record and read-only points/strikes audit history.

### 2. Strictly Manual Points & Strikes + Database-Level Anti-Tampering
- **Zero automatic points or strikes.** Approving, rejecting, or missing a deadline never alters scores automatically.
- PostgreSQL `BEFORE UPDATE` triggers (`trg_guard_member_update`, `trg_guard_task_update`) prevent direct REST API score tampering, self-verification, last-admin lockout, and member field edits even via browser DevTools.

### 3. Exports (CSV, JSON & Multi-Sheet Excel)
- **Scoreboard Exports**: `.csv` and `.json` (formula-injection hardened).
- **Complete Database Exports**: `.json` full backup, individual `.csv`/`.json` tables, and a 5-sheet `.xlsx` workbook.

### 4. APU MUN Branding & Dark Mode
- UN Diplomatic Blue (`#1D5B9B`), Deep Navy (`#123C69`), and Laurel Gold (`#C89B3C`) with **Dark / Light / System** mode toggle across 6 MUN chamber palettes.
- Custom SVG & PNG logos (`assets/logos/`), 28 bespoke SVG icons (`assets/icons/`), and 6 PNG button badges (`assets/icons-png/`).

## Running & Hosting

- **GitHub Pages (Production):** Push this folder to your GitHub repo and enable **Settings -> Pages -> Deploy from a branch (`main`, `/ (root)`)**.
- **Local Preview:** Double-click `Start-APU-MUN.bat` or run `node scripts/serve.mjs`, then open `http://127.0.0.1:4173/`.
- **Direct File Open:** Double-clicking `index.html` also loads `js/app.bundle.js` + the Supabase JS SDK and connects live to Supabase.
- **Keep Free Tier Awake:** Set GitHub Repo Secrets `SUPABASE_URL` and `SUPABASE_KEY` to activate `.github/workflows/keep-supabase-awake.yml` (pings every 5 days).

## Running Automated & Red-Team Tests

```bash
node --test tests/mun-workflow.test.js tests/export.test.js tests/redteam-ui.test.js tests/supabase-adapter.test.js
```
