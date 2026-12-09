# Khan Dera POS — One-Click Windows Setup (`deploy/`)

Automated installer for setting up **Khan Dera Restaurant POS** on the restaurant's Windows PC (Windows PowerShell 5.1 compatible, zero internet downloads inside the script).

For a fuller walkthrough and troubleshooting tips, see [docs/SETUP_SCRIPT.md](../docs/SETUP_SCRIPT.md).

---

## 1. Install Required Software First

Before running the script, install all of these free tools on the Windows PC:
1. **Node.js 22 LTS** (or newer) — https://nodejs.org
2. **PostgreSQL 18 or 19** — https://www.postgresql.org/download/windows/ (remember the `postgres` password and port, e.g. `5432`)
3. **Bixolon SRP-350plusIII Windows Driver** — install USB printer driver before running setup so it appears in the printer menu
4. **NSSM (Non-Sucking Service Manager)** — extract 64-bit `nssm.exe` to `C:\tools\nssm.exe` (https://nssm.cc/download)
5. **Google Chrome** — for `/pos` desktop & startup shortcut
6. **Google Drive for desktop** *(recommended)* — signed in so `BACKUP_DIR` syncs off the PC automatically

---

## 2. How to Run Setup

1. Copy the repository folder to its permanent location (for example `C:\restaurant-pos\`).
2. Open the `deploy\` folder, right-click **`setup.bat`**, and choose **Run as administrator**.
3. Answer the prompts on screen:
   - PostgreSQL `postgres` password (typed securely; never printed or logged)
   - Cashier Windows printer (numbered list from `Get-Printer`, or type exact name)
   - Single printer vs separate Kitchen LAN printer (and LAN IP if dual printer)
   - Backup directory (`C:\restaurant-pos-backups` default, or e.g. `G:\My Drive\restaurant-pos-backups`)
   - Owner (`admin`), one `cashier`, and optional second backup `admin` (passwords `>= 8` chars)
   - Optional Desktop shortcut (`Khan Dera POS`), Startup auto-open copy, and Private WiFi firewall rule for port `4000`

### Useful Flags (PowerShell)
```powershell
.\deploy\setup.ps1 -DryRun        # Print full plan without changing anything
.\deploy\setup.ps1 -SkipService   # Skip NSSM service install (no Admin required)
.\deploy\setup.ps1 -SkipBuild     # Skip frontend npm install / vite build
```

---

## 3. What If a Step Fails or You Re-Run?
- Every step is logged without secrets to `deploy\setup-log.txt`.
- If the database (`restaurant_pos`) **already exists**, the script refuses to drop or overwrite it and stops cleanly.
- If `backend\.env` **already exists**, the script does **not** overwrite it; it saves the newly generated settings to `backend\.env.new`.
- Fix the issue reported in the error message (for example, wrong Postgres password or missing `C:\tools\nssm.exe`), drop only an incomplete fresh test DB if setup aborted mid-creation, and re-run `deploy\setup.bat` as Administrator.

---

## 4. Still Manual After Setup
1. Open `/admin` -> **Settings**: confirm Tax = `0` and Service Charge = `0` (update only when needed).
2. Open `/admin` -> **Menu**: enter real item prices (unpriced items stay hidden on `/pos`).
3. Print one real **cashier receipt** and **kitchen ticket** on the Bixolon SRP-350plusIII (the cash drawer is manual; `OPEN_DRAWER=false`).
4. Click **Admin -> Backup Now** and verify a `.dump` file appears in `BACKUP_DIR` / Google Drive.
5. Set Windows **Sleep = Never** and reboot the PC once to verify auto-start (`http://localhost:4000/api/health`).
6. Finish all checks in [docs/GO_LIVE_CHECKLIST.md](../docs/GO_LIVE_CHECKLIST.md).
