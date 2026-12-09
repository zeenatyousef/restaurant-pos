# Khan Dera Restaurant POS — Windows PC Deployment Guide

This guide explains how to set up the Khan Dera Restaurant POS system on the restaurant's single Windows PC so the cashier screen, admin panel, printers, and daily backups run automatically.

---

## 1. Install Node.js & PostgreSQL and Create the Database

1. **Install Node.js LTS** (version 22 or newer):
   - Download the **LTS** Windows installer from https://nodejs.org and click Next through the installer.
2. **Install PostgreSQL 18**:
   - Download from https://www.postgresql.org/download/windows/.
   - During setup, write down the **password** you choose for the `postgres` user and the **port** (normally `5432`, or `55432` if changed).
3. **Create the database and load the schema, menu, and migrations** (follow this exact order):

   **Exact Database Setup Order (for restaurant PC):**
   1. Create the empty `restaurant_pos` database (`createdb`).
   2. Load `docs\schema.sql` (creates tables).
   3. Load `docs\seed_menu.sql` (loads the menu).
   4. Configure `backend\.env` and run `npm install` then `npm run migrate` in `backend\` (applies all `001`–`013` migrations safely in order and records them in `schema_migrations`).

   First, open **PowerShell** (or **bash**) and run steps 1–3 (replace `5432` with your port if different, and replace `<STRONG_PASSWORD>` with your PostgreSQL password):

   ```powershell
   # PowerShell
   $env:PGPASSWORD = "<STRONG_PASSWORD>"
   & "C:\Program Files\PostgreSQL\18\bin\createdb.exe" -U postgres -h 127.0.0.1 -p 5432 restaurant_pos
   & "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -h 127.0.0.1 -p 5432 -d restaurant_pos -f "C:\restaurant-pos\docs\schema.sql"
   & "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -h 127.0.0.1 -p 5432 -d restaurant_pos -f "C:\restaurant-pos\docs\seed_menu.sql"
   Remove-Item Env:PGPASSWORD   # clear the password when done
   ```
   ```bash
   # bash (Git Bash / macOS / Linux)
   export PGPASSWORD="<STRONG_PASSWORD>"
   createdb -U postgres -h 127.0.0.1 -p 5432 restaurant_pos
   psql -U postgres -h 127.0.0.1 -p 5432 -d restaurant_pos -f "/c/restaurant-pos/docs/schema.sql"
   psql -U postgres -h 127.0.0.1 -p 5432 -d restaurant_pos -f "/c/restaurant-pos/docs/seed_menu.sql"
   unset PGPASSWORD
   ```

   > **Clean Go-Live Database:** `schema.sql` + `seed_menu.sql` + `npm run migrate` creates a **fresh production database with zero test orders, zero test shifts, zero test purchases, and zero default user logins**. Tax (`tax_percent`) and service charge (`service_charge_percent`) default to `0` until updated in **Admin -> Settings**.

   Then configure `backend\.env` in Section 2 and run `npm run migrate` (step 4). You do **not** need to run the `.sql` files in `docs\migrations\` manually — `npm run migrate` tracks them in `schema_migrations`, safely handles older databases that already applied earlier filenames, and stops on the first error if anything goes wrong.

   Migrations applied in order (`001`–`013`):
   - `001_print_jobs_last_attempt.sql` — print retry timestamp
   - `002_menu_items_archived.sql` — menu item archiving (`is_archived`)
   - `003_users_token_version.sql` — JWT revocation (`token_version`)
   - `004_orders_amount_received.sql` — cash received & change tracking
   - `005_order_serial_no.sql` — non-resetting global `serial_no` on orders
   - `006_print_jobs_cancelled.sql` — `'cancelled'` print job status & `job_type`
   - `007_remove_online_payment.sql` — restrict payments to `cash` / `card`
   - `008_job_type_cancel_reason.sql` — kitchen cancel slip type & `cancellation_reason`
   - `009_payment_status_refunded.sql` — `'refunded'` option in `payment_status`
   - `010_shifts.sql` — `shifts` table for Z-report shift open/close
   - `011_shift_id_on_orders.sql` — link orders to shifts (`shift_id`)
   - `012_orders_cancelled_at.sql` — cancellation timestamp & shift (`cancelled_at`, `cancelled_shift_id`) for Z-report refunds
   - `013_payment_method_online.sql` — re-allow `online` payment method alongside `cash` and `card`

---

## 2. Copy the App, Configure `backend\.env`, and Build the Frontend

1. Copy the `restaurant-pos` project folder to a permanent location, e.g. `C:\restaurant-pos\`.
2. In `C:\restaurant-pos\backend\`, copy `.env.example` to `.env` and fill in your real values:

   ```env
   PORT=4000
   NODE_ENV=production
   DATABASE_URL=postgres://postgres:<STRONG_PASSWORD>@127.0.0.1:5432/restaurant_pos
   JWT_SECRET=<PUT_A_LONG_RANDOM_32_PLUS_CHARACTER_SECRET_HERE>
   ALLOW_SIGNUP=false
   PRINT_MODE=file
   CASHIER_PRINT_MODE=windows
   KITCHEN_PRINT_MODE=network
   CASHIER_PRINTER=BIXOLON SRP-350plusIII
   KITCHEN_PRINTER=
   KITCHEN_PRINTER_IP=192.168.1.50
   KITCHEN_PRINTER_PORT=9100
   OPEN_DRAWER=true
   DRAWER_PIN=0
   DRAWER_PULSE_ON=25
   DRAWER_PULSE_OFF=250
   CUT_MODE=partial
   PRINTER_STATUS_CHECK=false
   PG_BIN=C:\Program Files\PostgreSQL\18\bin
   BACKUP_DIR=G:\My Drive\restaurant-pos-backups
   BACKUP_HOUR=3
   ```

   > **Important:** In production (`NODE_ENV=production`), `JWT_SECRET` **must** be at least 32 characters long and not the default `'dev-secret-change-me'`, or the server will refuse to start. You can generate one with:
   > `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
   > Keep `ALLOW_SIGNUP=false` in production. See [backend/README.md](../backend/README.md) for all env defaults (omitting `BACKUP_DIR` defaults to `%APPDATA%\restaurant-pos-backups`). If using a **single Bixolon SRP-350plusIII** for both cashier and kitchen slips, set `KITCHEN_PRINT_MODE=windows` and leave `KITCHEN_PRINTER=` blank so kitchen jobs fall back to `CASHIER_PRINTER`.

3. Install backend dependencies and run database migrations:
   ```powershell
   cd C:\restaurant-pos\backend
   npm install
   npm run migrate -- --status   # check which migrations are pending
   npm run migrate               # apply pending migrations (001-013)
   ```

4. Build the frontend so the backend serves `/pos` and `/admin` directly on port `4000` (`VITE_USE_MOCK` must be `'true'` to enable mock data; leaving it empty/unset or `'false'` builds for the real backend):
   ```powershell
   # PowerShell
   cd C:\restaurant-pos\frontend
   npm install
   $env:VITE_USE_MOCK = "false"
   npm run build
   Remove-Item Env:VITE_USE_MOCK
   ```
   ```bash
   # bash
   cd /c/restaurant-pos/frontend
   npm install
   VITE_USE_MOCK=false npm run build
   ```
   Confirm `C:\restaurant-pos\frontend\dist\index.html` was created.

---

## 3. Create Users and Secure Default Settings

1. Create real **admin** and **cashier** accounts with strong passwords (at least 8 characters; never leave temporary test passwords) from `C:\restaurant-pos\backend\`:
   ```powershell
   cd C:\restaurant-pos\backend
   npm run create-user -- "Owner Name" owner <STRONG_PASSWORD> admin
   npm run create-user -- "Cashier Name" cashier1 <STRONG_PASSWORD> cashier
   ```
2. Start the server once (`scripts\start-prod.bat` on Windows, or `NODE_ENV=production node src/index.js` in bash) and open `http://localhost:4000/api/health` in Chrome. It should show `{"ok":true,"db":"connected",...}`.
3. Log in to the Admin Panel (`http://localhost:4000/admin`) with your admin account and configure:
   - Restaurant name, address, phone, and receipt footer (Settings).
   - Tax %, service charge %, and delivery charge (they default to `0`; update only if/when the restaurant turns them on).
   - Menu item prices & availability (items with blank/`NULL` price are hidden on the cashier screen until you set a price).
   - Create a second backup admin account from **Admin -> Users**.

---

## 4. Set Up the Bixolon Printer(s)

### A. Cashier USB Printer (Windows mode — Bixolon SRP-350plusIII)
1. Install the **Bixolon SRP-350plusIII** official Windows thermal printer driver and connect via USB.
2. Find its **exact** Windows printer name by opening **Control Panel -> Devices and Printers** or running in PowerShell:
   ```powershell
   Get-Printer | Select-Object Name
   ```
3. Put that exact name (for example `BIXOLON SRP-350plusIII`) into `CASHIER_PRINTER` in `backend\.env` (and/or **Admin -> Settings -> Cashier Printer**).
4. Set `CASHIER_PRINT_MODE=windows` and `OPEN_DRAWER=true` (only if an RJ11 cash drawer is plugged into the printer; leave `false` for manual drawers).

### B. Kitchen Printer (Single-Printer Fallback or Dual LAN Printer)
- **Single-printer restaurant setup:** Set `KITCHEN_PRINT_MODE=windows`, leave `KITCHEN_PRINTER=` empty in `backend\.env` (and Admin Settings blank), and kitchen tickets print on the same Bixolon cashier printer.
- **Dual-printer LAN setup (`network` mode):**
  1. Connect the kitchen thermal printer to the restaurant router with an Ethernet cable and print its network self-test page to see its IP and MAC address.
  2. Log in to your WiFi router and create a **DHCP Reservation (Static IP)** for the kitchen printer's MAC address (e.g. `192.168.1.50`), so its IP never changes after a power cut.
  3. Put that IP into `KITCHEN_PRINTER_IP` in `backend\.env` (and/or **Admin -> Settings -> Kitchen Printer IP**), with `KITCHEN_PRINTER_PORT=9100` and `KITCHEN_PRINT_MODE=network`.

### C. Test Both Printers
Log in as admin and click the Admin Settings test buttons, or call `POST /api/printers/test`:
```powershell
# PowerShell
$tok = (Invoke-RestMethod -Method Post -Uri "http://localhost:4000/api/auth/login" -ContentType "application/json" -Body '{"username":"owner","password":"<STRONG_PASSWORD>"}').token
Invoke-RestMethod -Method Post -Uri "http://localhost:4000/api/printers/test" -Headers @{ Authorization="Bearer $tok" } -ContentType "application/json" -Body '{"printer":"cashier"}'
Invoke-RestMethod -Method Post -Uri "http://localhost:4000/api/printers/test" -Headers @{ Authorization="Bearer $tok" } -ContentType "application/json" -Body '{"printer":"kitchen"}'
```
```bash
# bash
TOKEN=$(curl -s -X POST http://localhost:4000/api/auth/login -H "Content-Type: application/json" -d '{"username":"owner","password":"<STRONG_PASSWORD>"}' | node -pe "JSON.parse(require('fs').readFileSync(0,'utf8')).token")
curl -s -X POST http://localhost:4000/api/printers/test -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{"printer":"cashier"}'
curl -s -X POST http://localhost:4000/api/printers/test -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{"printer":"kitchen"}'
```

---

## 5. Auto-Start on Windows Boot (NSSM Recommended) + Chrome Shortcut

Use **NSSM (Non-Sucking Service Manager)** so the POS server starts automatically when Windows boots and restarts automatically if it ever crashes.

1. Download **NSSM** (free) from https://nssm.cc/download and extract `nssm.exe` (64-bit) to `C:\tools\nssm.exe`.
2. Open **Command Prompt as Administrator** and run:
   ```bat
   C:\tools\nssm.exe install KhanDeraPOS "C:\restaurant-pos\backend\scripts\start-prod.bat"
   C:\tools\nssm.exe set KhanDeraPOS AppDirectory "C:\restaurant-pos\backend"
   C:\tools\nssm.exe set KhanDeraPOS DisplayName "Khan Dera POS Server"
   C:\tools\nssm.exe set KhanDeraPOS Start SERVICE_AUTO_START
   C:\tools\nssm.exe set KhanDeraPOS AppStdout "C:\restaurant-pos\backend\logs\service-out.log"
   C:\tools\nssm.exe set KhanDeraPOS AppStderr "C:\restaurant-pos\backend\logs\service-err.log"
   C:\tools\nssm.exe start KhanDeraPOS
   ```
   To restart later after updates: `C:\tools\nssm.exe restart KhanDeraPOS`.

**Alternative (Windows Task Scheduler):**
Open **Task Scheduler -> Create Task** -> Trigger: *At startup* -> Action: *Start a program* -> `C:\restaurant-pos\backend\scripts\start-prod.bat`, Start in: `C:\restaurant-pos\backend`, and check *Run whether user is logged on or not*.

### Chrome Cashier Shortcut (Desktop & Auto-Open on Login)
1. Right-click the Windows Desktop -> **New -> Shortcut**.
2. Set the target (choose `--app` window or full `--kiosk` mode):
   ```text
   "C:\Program Files\Google\Chrome\Application\chrome.exe" --app=http://localhost:4000/pos
   ```
   *(For locked full-screen kiosk mode with no browser bar, use `--kiosk http://localhost:4000/pos` instead; press `Alt+F4` to exit.)*
3. Name the shortcut **Khan Dera POS**.
4. *(Optional auto-open on Windows login):* Press `Win+R`, run `shell:startup`, and copy the **Khan Dera POS** shortcut into that Startup folder so the cashier screen opens automatically after reboot once the NSSM service starts.

### Reboot Auto-Start Verification
Restart Windows cleanly once after setup, log in, and confirm without manually running any terminal:
1. `http://localhost:4000/api/health` returns `"ok": true, "db": "connected"`.
2. Chrome opens `/pos` cleanly and shows the seeded menu.

---

## 6. Windows Firewall & Database Security

1. **Allow port 4000 on Private WiFi only** (so tablets/phones on the restaurant WiFi can open `http://<PC-IP>:4000/pos`, while public networks stay blocked):
   Open **PowerShell as Administrator**:
   ```powershell
   New-NetFirewallRule -DisplayName "Khan Dera POS (Port 4000)" -Direction Inbound -Protocol TCP -LocalPort 4000 -Profile Private -Action Allow
   ```
2. **Keep PostgreSQL local only**:
   Check `C:\Program Files\PostgreSQL\18\data\postgresql.conf` and verify `listen_addresses = 'localhost'` (never `'*'`). Do **not** open port `5432`/`55432` in the firewall.

---

## 7. Power Settings & Backups

1. **Prevent Windows from sleeping** (otherwise tablets lose connection and 3:00 AM backups won't run):
   Open **Settings -> System -> Power & sleep** (or Control Panel -> Power Options) and set **Sleep: Never** when plugged in.
2. **Automatic Daily Backups** (no Task Scheduler needed for backups):
   - The server backs up the database by itself every night after `BACKUP_HOUR` (`3` = 3:00 AM), and on startup if today's backup is missing. It only runs while the server is running, so make sure the server starts with Windows (section above).
   - No password prompt: the server takes the password from `DATABASE_URL` in `backend\.env`. Never write the password in any script or chat.
   - Backups are saved as `restaurant_pos_YYYY-MM-DD_HHmm.dump` in `BACKUP_DIR` (last 30 kept). The folder is created automatically, but the **drive must exist**: if the PC has no `D:` drive, use e.g. `BACKUP_DIR=C:\restaurant-pos-backups`.
   - Check once after setup: restart the server, then confirm a new `.dump` file appears in `BACKUP_DIR`.
3. **Copy Off the PC** (if the PC dies, local backups die with it):
   - Best: install **Google Drive for desktop**, sign in with the restaurant's account, and set `BACKUP_DIR` to a folder inside it, e.g. `BACKUP_DIR=G:\My Drive\restaurant-pos-backups`. Every backup then uploads automatically. Restart the server after changing `.env`.
   - Also, once a week, copy the newest `.dump` file onto a **USB drive** kept outside the restaurant.
   - Running a manual backup or restore in PowerShell: set the password with `$env:PGPASSWORD = "..."` (not `set`), only on that PC, and clear it afterwards with `Remove-Item Env:PGPASSWORD`.
   - To restore a backup on a new PC, see [RESTORE.md](RESTORE.md).
   - **Deployment day check & First-Day Sign-Off:** after going live, open **Admin -> Backup Now** (or `POST /api/admin/backup`) and confirm a `.dump` file appears in your configured `BACKUP_DIR` (e.g. `G:\My Drive\restaurant-pos-backups`, or `%APPDATA%\restaurant-pos-backups\` if `BACKUP_DIR` was omitted) with size `> 0`. Complete every item in [GO_LIVE_CHECKLIST.md](GO_LIVE_CHECKLIST.md) before handover.

---

## 8. Troubleshooting

| Problem | What to check / fix |
| --- | --- |
| **Printer not printing** | 1. Check power, paper, and USB/LAN cable.<br>2. Open **Admin -> Print Jobs** (or `GET /api/print-jobs?status=failed`) to read `last_error`.<br>3. For cashier USB, check `Get-Printer` matches `CASHIER_PRINTER`. For kitchen LAN, run `ping 192.168.1.50` and test port `9100`.<br>4. Fix the issue and click **Retry** on the failed job. |
| **`"db": "not connected"` on `/api/health`** | 1. Open **Services (`services.msc`)** and make sure `postgresql-x64-18` is **Running**.<br>2. Verify `DATABASE_URL` port and password in `backend\.env`. |
| **Tablet/phone cannot open `http://<PC-IP>:4000/pos`** | 1. Confirm the PC and tablet are on the **same WiFi** and the Windows network profile is set to **Private** (not Public).<br>2. Run `ipconfig` on the PC to confirm `<PC-IP>` hasn't changed.<br>3. Re-check the Windows Firewall rule for TCP `4000`. |
| **Order numbers (`order_no`)** | `order_no` starts at `1` every day (`Asia/Karachi` midnight) via `next_order_no(CURRENT_DATE)` and never repeats within the same day. |
| **Where are logs & failed jobs?** | Request logs: `C:\restaurant-pos\backend\logs\YYYY-MM-DD.log`. Service logs (NSSM): `backend\logs\service-out.log` and `service-err.log`. Failed print jobs: `GET /api/print-jobs?status=failed`. |
