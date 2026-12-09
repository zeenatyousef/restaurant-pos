# Khan Dera Restaurant POS — Troubleshooting Guide

Verified symptoms, root causes, and fixes based on `backend/src/` behavior.

---

| Symptom | Likely Cause | Fix |
| --- | --- | --- |
| **Nothing prints (cashier or kitchen)** | Printer powered off / out of paper / USB unplugged; wrong `PRINT_MODE` (`file` instead of `windows`/`network`); printer name mismatch; wrong kitchen LAN IP. | 1. Confirm power, paper, and cables.<br>2. Check `backend/.env` (`PRINT_MODE`, `CASHIER_PRINT_MODE`, `KITCHEN_PRINT_MODE`) and Admin Settings.<br>3. For USB (`windows`), run `Get-Printer \| Select-Object Name` in PowerShell and match `CASHIER_PRINTER` / Admin Settings exactly.<br>4. For LAN (`network`), `ping <KITCHEN_PRINTER_IP>` and verify port `9100` + router DHCP reservation.<br>5. Run **Admin -> Settings -> Test Printer** (`POST /api/printers/test`). |
| **Print job failed / Retry needed** | Temporary printer disconnect, spooler offline (`PRINTER_STATUS_CHECK=true`), or LAN timeout (5s). Worker stops auto-retrying after **`MAX_AUTO_RETRIES = 3`** (`10s * retries` backoff). | 1. Open **Admin -> Print Jobs** (or `GET /api/print-jobs?status=failed`) and read `last_error`.<br>2. Fix cable/paper/printer offline toggle in Windows Devices & Printers.<br>3. Click **Retry** (`POST /api/print-jobs/:id/retry`). Note: jobs marked `'cancelled'` (from a cancelled order) cannot be retried (`400`). |
| **Backend fails to start** | PostgreSQL service stopped; wrong port/password in `DATABASE_URL`; `NODE_ENV=production` with weak/default `JWT_SECRET`; pending migrations; port `4000` in use. | 1. Open `services.msc` and ensure `postgresql-x64-*` is **Running**.<br>2. Check `backend/logs/service-err.log`: if it says `FATAL: In production (NODE_ENV=production), JWT_SECRET must be set... >= 32 characters`, set a 32+ char secret in `backend/.env`.<br>3. Run `cd backend && npm run migrate -- --status` and apply pending migrations (`npm run migrate`).<br>4. Verify `http://localhost:4000/api/health` (`"db": "connected"`). |
| **Login fails (`401`, `403`, or `429`)** | Wrong username/password (`401`); account deactivated (`403 "Account disabled"`); **10 failed attempts** within 5 minutes triggered rate limit (`429`). | 1. For `429` (`Too many failed login attempts. Please try again in 5 minutes.`), wait **5 minutes** for that IP + username lock to expire (or log in with a different account). Note: rate limiting is disabled under `NODE_ENV=test`.<br>2. If an admin forgot their password, reset locally via `node scripts/reset-admin-password.js <username> <STRONG_PASSWORD>` (see [ROLES_AND_ACCOUNTS.md](ROLES_AND_ACCOUNTS.md)). |
| **Cash drawer does not open automatically** | By design for this restaurant, the cash drawer is **manual** (`OPEN_DRAWER=false`). | Open the manual drawer directly with its key/latch. Only set `OPEN_DRAWER=true` if an RJ11 cash drawer is physically plugged into the Bixolon cashier printer's DK port (kicks on cashier slips only, never kitchen slips). |
| **Daily backup missing or fails** | Wrong `PG_BIN` path (e.g. pointing to version `18` when PostgreSQL `19` is installed, or vice versa); `BACKUP_DIR` drive missing (e.g. `D:` does not exist); Google Drive desktop not signed in; Windows went to Sleep before `BACKUP_HOUR` (3 AM). | 1. Check installed folder under `C:\Program Files\PostgreSQL\<VER>\bin` and set `PG_BIN` in `backend/.env` to match.<br>2. Set `BACKUP_DIR` to an existing drive/folder (e.g. `C:\restaurant-pos-backups` or `G:\My Drive\restaurant-pos-backups`) and restart the backend.<br>3. Set Windows **Sleep = Never** when plugged in.<br>4. Test with **Admin -> Backup Now** (`POST /api/admin/backup`). |
| **POS loads mock/stale demo data** | Frontend was built with `VITE_USE_MOCK=true`. | Rebuild `frontend/` with `VITE_USE_MOCK` unset or `'false'` (`npm run build`) and restart the backend so Express serves the updated `frontend/dist/`. |

---

## Where Logs & Output Files Live
- **API request logs:** `backend/logs/YYYY-MM-DD.log` (Pakistan `Asia/Karachi` dates).
- **NSSM service logs:** `backend/logs/service-out.log` and `backend/logs/service-err.log`.
- **Failed print job errors:** Stored in `print_jobs.last_error` (visible via **Admin -> Print Jobs** or `GET /api/print-jobs?status=failed`).
- **File-mode test slips (`PRINT_MODE=file`):** `backend/print-output/*.txt`.
