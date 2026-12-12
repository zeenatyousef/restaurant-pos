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
4. Install packages and apply all sorted SQL migrations (`001`–`015` from `docs/migrations/`, tracked in `schema_migrations`):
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
   - `014_one_open_shift.sql`
   - `015_customer_credit.sql`
   - `016_credit_order_payments.sql`
5. Start the server: `npm run dev`
6. Open `http://localhost:4000/api/health`. It should say `"db":"connected"`.

## Production & Auth Security Rules
- **`NODE_ENV=production`:** `JWT_SECRET` **must** be set to a random string of **at least 32 characters** and must **not** equal `'dev-secret-change-me'`; otherwise `src/index.js` logs `FATAL` and refuses to start. On DB failure, `GET /api/health` returns a generic error message (`"Database connection failed"`) instead of raw database error details.
- **`ALLOW_SIGNUP`:** Keep `ALLOW_SIGNUP=false` in production. When `false`, `POST /api/auth/signup` unconditionally returns `403` (including from `127.0.0.1`). Create accounts via `npm run create-user` or **Admin -> Users**.
- **Login rate limit (`POST /api/auth/login`):** In-memory per IP + username limiter allows up to **10 failed attempts** within **5 minutes**, then returns `429` (`"Too many failed login attempts. Please try again in 5 minutes."`) for **5 minutes**. A successful login resets the counter; disabled under `NODE_ENV=test`.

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
| `PG_BIN` | `C:\Program Files\PostgreSQL\18\bin` | Folder containing `pg_dump` / `psql` (set to your installed PostgreSQL `\bin` path, e.g. `18` or `19`) |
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
- **Settings (`GET /api/settings`, `PUT /api/settings`, `GET /api/settings/public`):**
  - `allow_credit` (boolean, default `false` when missing in DB) toggles Udhar (`credit`) order creation on `POST /api/orders` (`400 "Udhar (credit) is turned off"` when `false`). `auto_print` (boolean, default `true`) controls whether `POST /api/orders` auto-queues `print_jobs`. `GET /api/settings/public` is readable by any authenticated user (`admin` or `cashier`) and exposes only `{ "allow_credit": boolean, "tax_percent": number, "service_charge_percent": number, "delivery_charge": number, "auto_print": boolean }`.
- **Orders (`GET /api/orders`, `GET /api/orders/:id`, `POST /api/orders`, `POST /api/orders/:id/print`, `PATCH /api/orders/:id/status|payment`):**
  - `POST /api/orders/:id/print` (`{ "target": "receipt" | "kitchen" }`, `admin` or `cashier`) queues a print job with server-determined `is_reprint` (`201`, or `200 "already queued"` if already `pending`/`printing`; `400` on cancelled orders). Order list/detail include `print_status: { receipt, kitchen }`.
  - Order objects include `serial_no`, `customer_id`, `customer_name`, `credit_paid_now`, `credit_balance_due`, `customer_balance_after`, `customer_balance_current`, `cancellation_reason`, `cancelled_at`, and `cancelled_shift_id`. `POST /api/orders` (`payment_method: 'credit'`) accepts optional `paid_now` + `paid_now_method`; cancelling a credit order voids linked `paid_now` payments and returns `credit_advance_refunded`.
  - Cancelling an order via `PATCH /api/orders/:id/status` keeps `payment_status` as `'paid'` (if already paid) or `'unpaid'` (`credit` / unpaid) and includes `was_paid` (`true`/`false`) in the response.
  - `PATCH /api/orders/:id/payment` restricts cashiers to marking **unpaid** non-credit orders as `'paid'` (`403` on already-paid orders); admins can edit paid non-credit methods and switch `paid <-> unpaid`; `'refunded'` is rejected with `400` for everyone; `'credit'` orders are rejected (`400 "Credit orders are settled through customer payments"`) and switching to `'credit'` returns `400`.
  - Accepted payment methods: `POST /api/orders` allows `cash`, `card`, `online`, `credit` (or `null` -> unpaid); `PATCH /api/orders/:id/payment` allows `cash`, `card`, `online` (or `null`); `GET /api/orders?payment_method=...` and `GET /api/reports/export?type=sales&payment_method=...` allow `cash`, `card`, `online`, `credit` (plus `'unpaid'` on `GET /api/orders`). `amount_received` (`<= 10000000`) is stored only for paid `cash` orders (`card`, `online`, `credit`, and `unpaid` store `null`).
  - Input limits on `POST /api/orders`: `qty` integer `1..1000`, `notes` `<= 500` chars (order & item), `customer_name` `<= 120`, `delivery_address` `<= 300`, `table_no` `<= 20`. `credit` orders require an active `customer_id` and enforce `credit_limit`.
- **Customers & Udhar (`GET/POST /api/customers`, `PATCH /api/customers/:id`, `GET /api/customers/:id`, `POST /api/customers/:id/payments`, `POST /api/customers/payments/:paymentId/void`):**
  - Staff (`admin` + `cashier`) can list/search customers with dynamically computed balances, view customer ledger statements, and record recoveries (`cash`/`card`/`online`, `amount <= balance`).
  - Admin-only (`403` cashier): create/edit/deactivate customers, change `credit_limit`, and void payments belonging to the current open shift (`400 "Payment belongs to a closed shift"` otherwise).
- **Print jobs (`print_jobs` / `POST /api/print-jobs/:id/retry`):**
  - Supports `status = 'cancelled'` (queued/failed `'order'` jobs become `'cancelled'` when an order is cancelled) and `job_type` (`'order'` | `'cancel'`). Retrying a `'cancelled'` job returns `400`.
- **Shifts & Z-reports (`GET /api/shifts/preview`, `POST /api/shifts/open`, `POST /api/shifts/close`, `GET /api/shifts`):**
  - Migration `014_one_open_shift.sql` enforces at most one open shift via partial unique index `uq_shifts_one_open` (concurrent open races return `400` `"A shift is already open"` cleanly, or auto-open recovers via savepoint). Shared register shifts return `cash_sales_gross` (`cashSalesGross`), `online_sales` (`onlineSales`), `credit_sales` (`creditSales`), `credit_recoveries_cash` (`creditRecoveriesCash`), `credit_recoveries_card` (`creditRecoveriesCard`), `credit_recoveries_online` (`creditRecoveriesOnline`), `credit_recoveries_total` (`creditRecoveriesTotal`), `cash_refunds` (`cashRefunds`), `card_refunds` (`cardRefunds`), `online_refunds` (`onlineRefunds`), `expected_cash` (`expectedCash`), and `variance`. Net `sales_total` (`salesTotal`) includes `credit_sales`, while `expected_cash = opening_cash + cash_sales_gross + credit_recoveries_cash - cash_refunds`. Card/online refunds and card/online credit recoveries are tracked separately and never modify `expected_cash`. Old closed shifts default missing credit fields to `0`.
- **Reports (`GET /api/reports/monthly`, `/purchase-items`, `/credit`, `/export`):**
  - `from` / `to` (`YYYY-MM-DD`, inclusive) filter day-accurately (max 366 days) and both accept `?month=YYYY-MM`; omitting params on `/reports/monthly` returns all months. `GET /api/reports/credit` (admin) returns outstanding Udhar balances (`balance > 0`, optional `?as_of=YYYY-MM-DD`), and `GET /api/reports/export?type=credit_ledger` (admin) exports the UTF-8 BOM CSV ledger.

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
