# Backend (owner: Mehak)

Node.js 22 + Express + PostgreSQL. Serves the API on port 4000, prints the slips, and takes a daily database backup.
For installing on the restaurant PC, follow `docs/DEPLOYMENT.md`. For restoring a backup, see `docs/RESTORE.md`.

## Setup (development)
1. Install Node.js 22 LTS and PostgreSQL 18 (both free).
2. Create the database and load the schema and starter menu in order:
   ```powershell
   # PowerShell
   $env:PGPASSWORD = "<STRONG_PASSWORD>"
   createdb -U postgres restaurant_pos
   psql -U postgres -d restaurant_pos -f ../docs/schema.sql
   psql -U postgres -d restaurant_pos -f ../docs/seed_menu.sql
   Remove-Item Env:PGPASSWORD
   ```
   ```bash
   # bash (Git Bash / macOS / Linux)
   createdb -U postgres restaurant_pos
   psql -U postgres -d restaurant_pos -f ../docs/schema.sql
   psql -U postgres -d restaurant_pos -f ../docs/seed_menu.sql
   ```
3. Copy `.env.example` to `.env` (`Copy-Item .env.example .env` in PowerShell, `cp .env.example .env` in bash) and fill in `DATABASE_URL` and `JWT_SECRET` (long random text, at least 32 characters in production). Never commit `.env`.
4. Install packages and apply all sorted SQL migrations (`001`–`013` from `docs/migrations/`, tracked in `schema_migrations`):
   ```powershell
   npm install
   npm run migrate -- --status   # inspect applied vs pending migrations
   npm run migrate               # apply pending migrations safely (1 transaction each)
   ```
   Do not skip `npm run migrate`: without migrations login, printing, shifts, and refunds will not work. On existing databases where old filenames (`001`–`010`) were applied manually without `schema_migrations`, `npm run migrate` detects them and marks them as baseline without re-running failing DDL.

   Migration files (`docs/migrations/`):
   - `001_print_jobs_last_attempt.sql`
   - `002_menu_items_archived.sql`
   - `003_users_token_version.sql`
   - `004_orders_amount_received.sql`
   - `005_order_serial_no.sql`
   - `006_print_jobs_cancelled.sql`
   - `007_remove_online_payment.sql`
   - `008_job_type_cancel_reason.sql`
   - `009_payment_status_refunded.sql`
   - `010_shifts.sql`
   - `011_shift_id_on_orders.sql`
   - `012_orders_cancelled_at.sql`
   - `013_payment_method_online.sql`
5. Start the server: `npm run dev`
6. Open `http://localhost:4000/api/health`. It should say `"db":"connected"`.

## Production Rules (`NODE_ENV=production`)
- `JWT_SECRET` **must** be set to a random string of **at least 32 characters** and must **not** equal `'dev-secret-change-me'`; otherwise `src/index.js` logs `FATAL` and refuses to start.
- Keep `ALLOW_SIGNUP=false` in production so accounts are only created via CLI (`npm run create-user`) or by an admin inside `/admin`.

## Settings in `.env`
All 21 environment variables read by `src/config.js`:

| Key | Default | Meaning |
| --- | --- | --- |
| `PORT` | `4000` | API HTTP port |
| `NODE_ENV` | `development` | `development` or `production` (production refuses weak/default `JWT_SECRET`) |
| `DATABASE_URL` | *(required)* | `postgres://<USER>:<STRONG_PASSWORD>@<HOST>:<PORT>/<DBNAME>` |
| `JWT_SECRET` | `dev-secret-change-me` | Secret used to sign JWTs (`>= 32` chars and non-default in production) |
| `ALLOW_SIGNUP` | `false` | Set `'true'` to allow public `POST /api/auth/signup`; keep `false` in production |
| `PRINT_MODE` | `file` | Default mode if per-printer override unset: `file`, `windows`, or `network` |
| `CASHIER_PRINT_MODE` | `""` | Optional override for cashier slips (`file`, `windows`, or `network`) |
| `KITCHEN_PRINT_MODE` | `""` | Optional override for kitchen slips (`file`, `windows`, or `network`) |
| `CASHIER_PRINTER` | `""` | Exact Windows printer name for cashier (`windows` mode; Admin Settings fallback) |
| `KITCHEN_PRINTER` | `""` | Exact Windows printer name for kitchen (`windows` mode; falls back to cashier printer if unset) |
| `KITCHEN_PRINTER_IP` | `""` | Kitchen thermal printer IP (`network` mode; Admin Settings fallback; `.env.example` sets `192.168.1.50`) |
| `KITCHEN_PRINTER_PORT` | `9100` | Kitchen network printer TCP port (`network` mode) |
| `OPEN_DRAWER` | `false` | `'true'` kicks RJ11 cash drawer on **cashier** slips only (never kitchen slips) |
| `DRAWER_PIN` | `0` | Cash drawer kick pin (`0` or `1`) in `ESC p <pin> <on> <off>` (invalid logs warning & uses `0`) |
| `DRAWER_PULSE_ON` | `25` | Drawer kick ON pulse (`0`–`255`, invalid logs warning & uses `25`) |
| `DRAWER_PULSE_OFF` | `250` | Drawer kick OFF pulse (`0`–`255`, invalid logs warning & uses `250`) |
| `CUT_MODE` | `partial` | Paper cut mode: `partial`, `full`, or `none` (invalid logs warning & uses `partial`) |
| `PRINTER_STATUS_CHECK` | `false` | `'true'` checks Windows spooler offline state before sending RAW bytes |
| `PG_BIN` | `C:\Program Files\PostgreSQL\18\bin` | Folder containing `pg_dump` / `psql` executables for backups |
| `BACKUP_DIR` | `%APPDATA%\restaurant-pos-backups` *(or `$HOME/restaurant-pos-backups`)* | Daily backup output folder (last 30 `.dump` files kept) |
| `BACKUP_HOUR` | `3` | Hour of day (`0`–`23`) when automatic daily backup runs |

### Printing Modes & Bixolon SRP-350plusIII Setup
- **Modes:**
  - `file` — writes plain text + raw ESC/POS metadata into `backend/print-output/` (development/testing, no hardware required).
  - `windows` — sends raw ESC/POS bytes via PowerShell (`src/printing/rawPrint.ps1`) to a Windows spooler printer name.
  - `network` — opens a TCP socket (5s timeout) directly to `<KITCHEN_PRINTER_IP>:<KITCHEN_PRINTER_PORT>` (typically port `9100`).
- **Single-printer vs dual-printer (Bixolon SRP-350plusIII, 80mm / 42 columns):**
  - **Single printer:** Set `CASHIER_PRINT_MODE=windows`, `KITCHEN_PRINT_MODE=windows`, `CASHIER_PRINTER=<exact Bixolon Windows printer name>`, and leave `KITCHEN_PRINTER=` empty (and Admin Settings kitchen printer empty). `src/printing/printers.js` falls back to the cashier printer with a single startup warning `[printing] No kitchen printer configured...`.
  - **Dual printers:** Either set `KITCHEN_PRINT_MODE=windows` with a second Windows printer name in `KITCHEN_PRINTER` (or Admin Settings `kitchen_printer_name`), **or** set `KITCHEN_PRINT_MODE=network` with `KITCHEN_PRINTER_IP` (or Admin Settings `kitchen_printer_ip`) and `KITCHEN_PRINTER_PORT=9100`.
- Values saved in the Admin Panel **Settings** (`cashier_printer` when not left at the `CASHIER_PRINTER_WINDOWS_NAME` placeholder, `kitchen_printer_name`, and `kitchen_printer_ip`) take precedence over `.env`.

## How it works
- `src/routes/`: all API endpoints (auth, menu, orders, printing, purchases, reports, settings, users, admin).
- Every request except login checks the user in the database, so a deactivated user or a changed password logs them out at once.
- `POST /api/orders` saves the order and its 2 print jobs (cashier and kitchen) in one transaction. Prices always come from the database.
- Discounts are disabled: any discount above 0 is rejected with 400.
- `src/printing/worker.js` prints pending jobs and retries failed ones automatically (up to 3 times). A failed job can also be retried from the cashier screen.
- `src/printing/templates/`: slip layouts, owned by Zeenat. Slips are 42 characters wide (Bixolon SRP-350plusIII, 80mm).
- `src/backup.js`: daily `pg_dump` backup.

### API & Response Changes
- **Orders (`GET /api/orders`, `GET /api/orders/:id`, `POST /api/orders`, `PATCH /api/orders/:id/status|payment`):**
  - Order objects include `serial_no`, `cancellation_reason`, `cancelled_at`, and `cancelled_shift_id`.
  - Cancelling an order via `PATCH /api/orders/:id/status` keeps `payment_status` as `'paid'` (if already paid) and includes `was_paid` (`true`/`false`) in the response.
  - Accepted payment methods (`POST /api/orders`, `PATCH /api/orders/:id/payment`, `GET /api/orders?payment_method=...`, and `GET /api/reports/export?type=sales&payment_method=...`): `cash`, `card`, `online` (plus `'unpaid'` filter on `GET /api/orders`). `amount_received` is stored only for paid `cash` orders (`card`, `online`, and `unpaid` store `null`).
- **Print jobs (`print_jobs` / `POST /api/print-jobs/:id/retry`):**
  - Supports `status = 'cancelled'` (queued/failed `'order'` jobs become `'cancelled'` when an order is cancelled) and `job_type` (`'order'` | `'cancel'`). Retrying a `'cancelled'` job returns `400`.
- **Shifts & Z-reports (`GET /api/shifts/preview`, `POST /api/shifts/open`, `POST /api/shifts/close`, `GET /api/shifts`):**
  - Shared register shifts returning `cash_sales_gross` (`cashSalesGross`), `online_sales` (`onlineSales`), `cash_refunds` (`cashRefunds`), `card_refunds` (`cardRefunds`), `online_refunds` (`onlineRefunds`), `expected_cash` (`expectedCash`), and `variance`. Card and online refunds are tracked separately and never deducted from `expected_cash`.
- **Reports (`GET /api/reports/monthly`, `GET /api/reports/purchase-items`):**
  - `from` / `to` (`YYYY-MM-DD`, inclusive) filter day-accurately (max 366 days) and both accept `?month=YYYY-MM`; omitting params on `/reports/monthly` returns all months.

## Scripts
| Command | Use |
| --- | --- |
| `npm run dev` | Start with auto-reload (development) |
| `npm start` | Start normally |
| `npm test` | Run Node integration/unit tests (`backend/tests/*.test.js`) |
| `npm run test:printing` | Run `bun:test` suites (`src/config.test.js`, `src/printing/**/*.test.js`) |
| `npm run migrate` | Apply pending SQL migrations (`--status` to inspect) |
| `scripts\start-prod.bat` | Start in production mode on Windows (bash/POSIX: `NODE_ENV=production node src/index.js`) |
| `npm run create-user -- "Name" username password role` | Create a user (`admin` or `cashier`) |

Both `npm test` and `npm run test:printing` must pass before merging. `bun` is optional on Windows (only needed to run the `bun:test` files directly): install via `powershell -c "irm bun.sh/install.ps1 | iex"` (or `npm install -g bun`).

## Create the first admin
Run this once on the restaurant PC after setup (replace `<STRONG_PASSWORD>`):

```powershell
npm run create-user -- "Zeenat" admin <STRONG_PASSWORD> admin
```

The password must be at least 8 characters for every role. Usernames are not case-sensitive. After signing in, create a second admin and the cashier accounts from the Admin Panel's **Users** page so you have a backup admin.

## Forgot the admin password
If the admin password is forgotten or all admin accounts are locked/deactivated, someone trusted with physical access to the restaurant PC can reset it locally:

1. Open Command Prompt / PowerShell / bash inside `backend/` on the restaurant PC.
2. Make sure `.env` has `DATABASE_URL` and `npm install` has been run.
3. Run:
   ```powershell
   node scripts/reset-admin-password.js <username> <new_password>
   ```
4. The password must be at least 8 characters. The script updates the password, logs out old sessions and re-activates the account.
5. **Security note:** run this only directly on the restaurant PC, never over the network.
