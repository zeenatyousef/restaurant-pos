# Khan Dera Restaurant POS — Windows Setup Script Guide

Use `deploy\setup.bat` (which runs `deploy\setup.ps1` using built-in **Windows PowerShell 5.1**) to set up a clean restaurant Windows PC quickly without typing manual commands.

For manual step-by-step instructions, see [DEPLOYMENT.md](DEPLOYMENT.md).

---

## 1. Software to Install Before Running Setup

The setup script makes **zero internet downloads**. Install these beforehand:
1. **Node.js 22 LTS** (or newer) with `npm`.
2. **PostgreSQL 18 or 19** — remember the `postgres` password and port (`5432` default).
3. **Bixolon SRP-350plusIII driver** — connect the USB printer and install its official Windows driver so it shows in `Get-Printer`.
4. **NSSM** — extract 64-bit `nssm.exe` to `C:\tools\nssm.exe` (or put it on `PATH`).
5. **Google Chrome** — used for the Cashier desktop/startup shortcut.
6. **Google Drive for desktop** *(recommended)* — sign in so your `BACKUP_DIR` (e.g. `G:\My Drive\restaurant-pos-backups`) syncs off-PC automatically.

---

## 2. Running the Script

1. Place the project in its permanent folder (for example `C:\restaurant-pos\`).
2. Right-click **`deploy\setup.bat`** -> **Run as administrator**.
   - *(Why Administrator? Creating the `KhanDeraPOS` NSSM service and Windows Firewall rule requires elevation. You can pass `-SkipService` in PowerShell if testing without Admin.)*
3. You can also preview the full plan safely first without changing anything:
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy\setup.ps1 -DryRun
   ```

### Optional Parameters (`setup.ps1`)
| Parameter | Default | Purpose |
| --- | --- | --- |
| `-InstallDir` | Parent of `deploy\` | Root repository folder |
| `-DbName` | `restaurant_pos` | PostgreSQL database name to create |
| `-PgPort` | `5432` | Local PostgreSQL TCP port |
| `-SkipService` | Off | Skip NSSM service installation (no Admin required) |
| `-SkipBuild` | Off | Skip `frontend\` `npm install` and `npm run build` |
| `-DryRun` | Off | Print the planned steps and exit without changing anything |

---

## 3. What the Script Asks & What It Does

### Prompts
1. **PostgreSQL `postgres` password** (hidden input via `SecureString`; never logged or printed).
2. **Cashier Windows printer**: displays a numbered list from `Get-Printer` (also lets you type a name manually or leave blank to configure later).
3. **Kitchen printer mode**: Single printer (cashier & kitchen share the Bixolon) or separate Kitchen LAN printer (asks IP, defaults to `192.168.1.50` port `9100`).
4. **Backup folder (`BACKUP_DIR`)**: defaults to `C:\restaurant-pos-backups` (or enter a Google Drive folder such as `G:\My Drive\restaurant-pos-backups`). Verifies the drive exists and creates the folder.
5. **Initial user accounts**: prompts for Owner (`admin`) + one `cashier` + optional second backup `admin` (names, usernames, and confirmed `>= 8`-character passwords).
6. **Optional Windows conveniences**: asks before creating the Desktop Chrome `--app=http://localhost:4000/pos` shortcut, copying it to Startup, and adding the Private WiFi firewall rule for port `4000`.

### Automated Actions (11 Steps)
1. **Pre-checks:** Administrator check (unless `-SkipService`), `node >= 22`, `npm`, highest `C:\Program Files\PostgreSQL\*\bin`, `nssm.exe`, and required repo files.
2. **Prompts:** Captures configuration securely in memory.
3. **Database:** Refuses cleanly if `<DbName>` already exists (never drops existing data); otherwise creates DB and loads `docs\schema.sql` then `docs\seed_menu.sql` (`ON_ERROR_STOP=1`).
4. **Environment file:** Generates `backend\.env` (`NODE_ENV=production`, `ALLOW_SIGNUP=false`, fresh 64-hex `JWT_SECRET`, URL-encoded `DATABASE_URL` supporting special characters, `OPEN_DRAWER=false`, `CUT_MODE=partial`, detected `PG_BIN`, `BACKUP_DIR`). If `backend\.env` already exists, writes `backend\.env.new` instead of overwriting.
5. **Backend packages & migrations:** Runs `npm install`, `npm run migrate`, and checks `--status` confirms **all migrations in `docs\migrations\` are recorded with `0 pending`**.
6. **Frontend build:** Runs `npm install` and `npm run build` with `VITE_USE_MOCK=false` (unless `-SkipBuild` or `frontend\dist\index.html` already exists).
7. **Users:** Creates accounts via `backend\scripts\create-user.js`.
8. **NSSM service:** Creates `backend\logs\`, registers `KhanDeraPOS` (`SERVICE_AUTO_START`), configures stdout/stderr logs, and starts it (prompts before touching an existing service).
9. **Health check:** Polls `http://localhost:4000/api/health` up to 30 seconds for `ok:true` and `db:connected`.
10. **Shortcuts & Firewall:** Creates optional Desktop/Startup shortcut, optional Private TCP `4000` firewall rule, and reminds you to set Windows **Sleep = Never**.
11. **Summary:** Prints URLs, backup folder, and manual go-live items.

---

## 4. Re-Running & Failure Recovery

- Check **`deploy\setup-log.txt`** to see which numbered step succeeded or failed (passwords, `JWT_SECRET`, and `DATABASE_URL` are never written to the log).
- **Database already exists:** The script always refuses to touch an existing database.
  - If an earlier run failed *after* creating the DB but *before* finishing setup, either fix the step manually (e.g. run `npm run migrate` / `create-user` / NSSM commands from [DEPLOYMENT.md](DEPLOYMENT.md)), or — **only if it is an empty failed install with no live sales** — drop the incomplete DB and re-run.
- **`backend\.env` already exists:** Never overwritten; compare `backend\.env.new` before keeping or deleting it.

---

## 5. Manual Steps Remaining After Script Finishes

Even after a green setup run, complete these on-site checks (full list in [GO_LIVE_CHECKLIST.md](GO_LIVE_CHECKLIST.md)):
1. **Settings:** Open `http://localhost:4000/admin` -> **Settings** and verify Tax = `0` and Service Charge = `0`.
2. **Menu prices:** Enter real prices in **Admin -> Menu** (items without prices stay hidden from `/pos`).
3. **Printer test:** Print a real cashier receipt and kitchen ticket on the **Bixolon SRP-350plusIII** (note the cash drawer is manual, `OPEN_DRAWER=false`).
4. **Backup Now:** Click **Admin -> Backup Now** and confirm a `.dump` file appears in `BACKUP_DIR` and syncs to Google Drive.
5. **Reboot test:** Set Windows **Sleep = Never**, restart the PC, and verify `/api/health` and the Chrome `/pos` shortcut work automatically.
