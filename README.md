# Khan Dera Restaurant POS

Order taking, 80mm thermal slip printing (cashier receipt + kitchen ticket), purchases, daily expenses, sales reports, and automatic daily PostgreSQL backups for **Khan Dera Restaurant & Fast Food**.
Designed to run locally on a single Windows PC using free, open-source software (Node.js 22 LTS, PostgreSQL 18, Express, React + Vite).

---

## Repository Structure

| Path | Purpose | Owner |
| --- | --- | --- |
| `backend/` | Express API, PostgreSQL queries, print worker, daily `pg_dump` backup scheduler ([backend/README.md](backend/README.md)) | Mehak |
| `frontend/` | React + Vite + Tailwind app (`/pos` cashier & `/admin` panel) ([frontend/README.md](frontend/README.md)) | Rabia (`/pos`), Zeenat (`/admin`) |
| `docs/` | Schema (`schema.sql`), starter menu (`seed_menu.sql`), migrations (`docs/migrations/`), [DEPLOYMENT](docs/DEPLOYMENT.md), [RESTORE](docs/RESTORE.md), [GO_LIVE_CHECKLIST](docs/GO_LIVE_CHECKLIST.md), [BUSINESS_RULES](docs/BUSINESS_RULES.md), [ROLES_AND_ACCOUNTS](docs/ROLES_AND_ACCOUNTS.md), [TROUBLESHOOTING](docs/TROUBLESHOOTING.md), [QA_SUMMARY](docs/QA_SUMMARY.md) | Mehak |

---

## Documentation

- **Windows PC Production Setup:** [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
- **One-Click Windows Setup Script:** [docs/SETUP_SCRIPT.md](docs/SETUP_SCRIPT.md) (`deploy\setup.bat`)
- **Go-Live Checklist:** [docs/GO_LIVE_CHECKLIST.md](docs/GO_LIVE_CHECKLIST.md)
- **Business Rules & Invariants:** [docs/BUSINESS_RULES.md](docs/BUSINESS_RULES.md)
- **Roles & Accounts Guide:** [docs/ROLES_AND_ACCOUNTS.md](docs/ROLES_AND_ACCOUNTS.md)
- **Database Restore Guide:** [docs/RESTORE.md](docs/RESTORE.md)
- **Troubleshooting Guide:** [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)
- **QA Test Summary (Rounds 1–5 & Pre-Go-Live):** [docs/QA_SUMMARY.md](docs/QA_SUMMARY.md)
- **Docs Index:** [docs/README.md](docs/README.md)
- **Backend Setup & Env Reference:** [backend/README.md](backend/README.md)
- **Frontend Setup & Mock Mode:** [frontend/README.md](frontend/README.md)

---

## Quick Start (Development)

Follow this exact setup order (`createdb` -> `schema.sql` -> `seed_menu.sql` -> `backend/.env` -> `npm install` -> `npm run migrate`):

### 1. Backend (`http://localhost:4000`)
1. Create the database and apply `docs/schema.sql` and `docs/seed_menu.sql`:
   ```powershell
   # PowerShell (set password once cleanly; remove afterwards)
   $env:PGPASSWORD = "<STRONG_PASSWORD>"
   createdb -U postgres restaurant_pos
   psql -U postgres -d restaurant_pos -f docs/schema.sql
   psql -U postgres -d restaurant_pos -f docs/seed_menu.sql
   Remove-Item Env:PGPASSWORD
   ```
   ```bash
   # bash (Git Bash / macOS / Linux)
   createdb -U postgres restaurant_pos
   psql -U postgres -d restaurant_pos -f docs/schema.sql
   psql -U postgres -d restaurant_pos -f docs/seed_menu.sql
   ```
2. Configure environment, install dependencies, apply migrations (`docs/migrations/`), and start the API (see [backend/README.md](backend/README.md)):
   ```powershell
   cd backend
   Copy-Item .env.example .env   # bash: cp .env.example .env
   # Edit backend/.env and fill in DATABASE_URL and JWT_SECRET (32+ chars in production)
   npm install
   npm run migrate -- --status
   npm run migrate
   npm run dev
   ```
   Verify `http://localhost:4000/api/health` returns `"ok": true, "db": "connected"`.

### 2. Frontend (`http://localhost:5173`)
> **Mock mode note:** `VITE_USE_MOCK` must be **exactly `'true'`** to use local mock JSON data (`src/api/index.js`). Leaving `VITE_USE_MOCK` empty/unset (or setting `'false'`) connects to the real backend at `/api`.

```powershell
cd frontend
Copy-Item .env.example .env   # bash: cp .env.example .env
npm install
npm run dev
```
Open `http://localhost:5173/pos` (cashier) or `http://localhost:5173/admin` (admin).

---

## Tests & Build

### Backend (`backend/`)
```powershell
cd backend
npm test                # Node integration/unit tests (backend/tests/*.test.js, 20 tests)
npm run test:printing   # Printing & config tests via Bun (src/config.test.js, src/printing/**/*.test.js)
```
(`bun` is optional on Windows; see [backend/README.md](backend/README.md) for install steps.)

### Frontend (`frontend/`)
```powershell
cd frontend
npm run build      # production Vite + PWA build (VITE_USE_MOCK unset = real backend)
npm test           # Vitest unit/component tests
npm run test:e2e   # Playwright end-to-end tests (mock mode)
```

---

## Git Rules
- `main` is always kept working. Never push to `main` directly or force-push.
- Create a feature/docs branch (e.g. `feature/backend`, `feature/cashier`, `feature/admin`, `docs/...`), commit clearly, and open a Pull Request for review before merging.
- Never commit `.env`, `.dump` backups, or generated `print-output/` / `logs/` files.
