# Restoring a Database Backup (Khan Dera POS)

Backups are created by `backend/src/backup.js` using custom PostgreSQL archive format (`pg_dump -Fc`), named `restaurant_pos_YYYY-MM-DD_HHmm.dump` (up to 30 most recent files kept), inside your configured `BACKUP_DIR` (defaults to `%APPDATA%\restaurant-pos-backups` on Windows / `$HOME/restaurant-pos-backups` on POSIX, or a synced folder such as `G:\My Drive\restaurant-pos-backups`).

---

## 1. Prerequisites on the Windows PC
1. Install **PostgreSQL** (18 or 19 — note the installed version folder under `C:\Program Files\PostgreSQL\`, your `postgres` password, and port, e.g. `5432` or `55432`).
2. Locate your latest `.dump` file (for example `restaurant_pos_2026-12-03_0300.dump`) from your USB drive, Google Drive, or `BACKUP_DIR`.

---

## 2. Verify a Backup Safely Using a Scratch Database (Recommended Before Replacing Production)

Always test a `.dump` file on a temporary scratch database first so you do not overwrite live data if a file is incomplete.

### PowerShell
```powershell
$env:PGPASSWORD = "<STRONG_PASSWORD>"
$PG_BIN = (Get-ChildItem "C:\Program Files\PostgreSQL\*\bin" | Sort-Object FullName -Descending | Select-Object -First 1).FullName

# 1. Create scratch DB and restore (use your real .dump path, e.g. C:\restaurant-pos-backups\... or G:\My Drive\...)
& "$PG_BIN\createdb.exe" -U postgres -h 127.0.0.1 -p 5432 restaurant_pos_restore_check
& "$PG_BIN\pg_restore.exe" -U postgres -h 127.0.0.1 -p 5432 -d restaurant_pos_restore_check --no-owner --no-privileges "C:\restaurant-pos-backups\restaurant_pos_2026-12-03_0300.dump"

# 2. Check row counts across core tables (compare against source DB)
& "$PG_BIN\psql.exe" -U postgres -h 127.0.0.1 -p 5432 -d restaurant_pos_restore_check -c "SELECT (SELECT COUNT(*) FROM orders) AS orders, (SELECT COUNT(*) FROM order_items) AS order_items, (SELECT COUNT(*) FROM purchases) AS purchases, (SELECT COUNT(*) FROM expenses) AS expenses, (SELECT COUNT(*) FROM shifts) AS shifts, (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM customers) AS customers, (SELECT COUNT(*) FROM customer_payments) AS customer_payments;"

# 3. Drop the scratch DB when satisfied
& "$PG_BIN\dropdb.exe" -U postgres -h 127.0.0.1 -p 5432 restaurant_pos_restore_check
Remove-Item Env:PGPASSWORD
```

### bash (Git Bash / macOS / Linux)
```bash
export PGPASSWORD="<STRONG_PASSWORD>"

# 1. Create scratch DB and restore
createdb -U postgres -h 127.0.0.1 -p 5432 restaurant_pos_restore_check
pg_restore -U postgres -h 127.0.0.1 -p 5432 -d restaurant_pos_restore_check --no-owner --no-privileges "/c/restaurant-pos-backups/restaurant_pos_2026-12-03_0300.dump"

psql -U postgres -h 127.0.0.1 -p 5432 -d restaurant_pos_restore_check -c "
SELECT (SELECT COUNT(*) FROM orders) AS orders,
       (SELECT COUNT(*) FROM order_items) AS order_items,
       (SELECT COUNT(*) FROM purchases) AS purchases,
       (SELECT COUNT(*) FROM expenses) AS expenses,
       (SELECT COUNT(*) FROM shifts) AS shifts,
       (SELECT COUNT(*) FROM users) AS users,
       (SELECT COUNT(*) FROM customers) AS customers,
       (SELECT COUNT(*) FROM customer_payments) AS customer_payments;"

dropdb -U postgres -h 127.0.0.1 -p 5432 restaurant_pos_restore_check
unset PGPASSWORD
```

---

## 3. Full Restore Into Production `restaurant_pos`

### Step A: Create a fresh empty database
```powershell
# PowerShell ($PG_BIN resolved as in Section 2)
$env:PGPASSWORD = "<STRONG_PASSWORD>"
$PG_BIN = (Get-ChildItem "C:\Program Files\PostgreSQL\*\bin" | Sort-Object FullName -Descending | Select-Object -First 1).FullName
& "$PG_BIN\createdb.exe" -U postgres -h 127.0.0.1 -p 5432 restaurant_pos
```
```bash
# bash
export PGPASSWORD="<STRONG_PASSWORD>"
createdb -U postgres -h 127.0.0.1 -p 5432 restaurant_pos
```

### Step B: Restore the `.dump` file into `restaurant_pos`
```powershell
# PowerShell
& "$PG_BIN\pg_restore.exe" -U postgres -h 127.0.0.1 -p 5432 -d restaurant_pos --no-owner --no-privileges "C:\restaurant-pos-backups\restaurant_pos_2026-12-03_0300.dump"
```
```bash
# bash
pg_restore -U postgres -h 127.0.0.1 -p 5432 -d restaurant_pos --no-owner --no-privileges "/c/restaurant-pos-backups/restaurant_pos_2026-12-03_0300.dump"
```

> **Note:** If you are restoring into an **already existing** database and want to replace its tables and data, stop the backend service first and add `--clean --if-exists` before the `.dump` file path.

### Step C: Verify the restored data & schema
```powershell
# PowerShell
& "$PG_BIN\psql.exe" -U postgres -h 127.0.0.1 -p 5432 -d restaurant_pos -c "SELECT (SELECT COUNT(*) FROM orders) AS orders, (SELECT COUNT(*) FROM order_items) AS order_items, (SELECT COUNT(*) FROM purchases) AS purchases, (SELECT COUNT(*) FROM expenses) AS expenses, (SELECT COUNT(*) FROM shifts) AS shifts, (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM customers) AS customers, (SELECT COUNT(*) FROM customer_payments) AS customer_payments, (SELECT COUNT(*) FROM categories) AS categories, (SELECT COUNT(*) FROM menu_items) AS menu_items;"
Remove-Item Env:PGPASSWORD
```
```bash
# bash
psql -U postgres -h 127.0.0.1 -p 5432 -d restaurant_pos -c "SELECT (SELECT COUNT(*) FROM orders) AS orders, (SELECT COUNT(*) FROM order_items) AS order_items, (SELECT COUNT(*) FROM purchases) AS purchases, (SELECT COUNT(*) FROM expenses) AS expenses, (SELECT COUNT(*) FROM shifts) AS shifts, (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM customers) AS customers, (SELECT COUNT(*) FROM customer_payments) AS customer_payments, (SELECT COUNT(*) FROM categories) AS categories, (SELECT COUNT(*) FROM menu_items) AS menu_items;"
unset PGPASSWORD
```

---

## 4. Start the POS Server
1. Confirm `backend\.env` points `DATABASE_URL` to the restored `restaurant_pos` database.
2. Inside `backend/`, run `npm run migrate -- --status` to confirm all 15 migrations are applied (`0 pending`).
3. Start the backend (`npm start`, `scripts\start-prod.bat`, or `C:\tools\nssm.exe start KhanDeraPOS`) and open `http://localhost:4000/api/health` to confirm `"ok": true, "db": "connected"`.
