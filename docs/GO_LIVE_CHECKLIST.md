# Khan Dera Restaurant POS — Go-Live Checklist

Complete every item below on the restaurant Windows PC before handover. See [DEPLOYMENT.md](DEPLOYMENT.md) for setup commands and [BUSINESS_RULES.md](BUSINESS_RULES.md) for rule details.

---

## 1. Clean Database, Accounts & Production Env
- [ ] **Clean go-live DB (zero test data):** created `restaurant_pos` and ran `docs/schema.sql` -> `docs/seed_menu.sql` -> `cd backend && npm run migrate`. Confirm `npm run migrate -- --status` shows **13 recorded, 0 pending**, and `orders`, `shifts`, `purchases`, and `expenses` have `0` test rows.
- [ ] **Real user accounts created:** created primary **admin**, backup **admin**, and **cashier** accounts via `npm run create-user` (or **Admin -> Users**), all with strong passwords (`>= 8` characters). No temporary test passwords remain.
- [ ] **Production security settings:** `backend/.env` has `NODE_ENV=production`, `ALLOW_SIGNUP=false`, and a random `JWT_SECRET` of at least 32 characters.
- [ ] **Real backend frontend build:** `frontend/dist/index.html` was built with `VITE_USE_MOCK` unset or `'false'` (never `'true'`), and `http://localhost:4000/api/health` returns `"ok": true, "db": "connected"`.

## 2. Admin Settings & Menu Setup
- [ ] **Tax & service charge start at 0:** confirm in **Admin -> Settings** that `tax_percent = 0` and `service_charge_percent = 0` (client can enter tax or service charge later through Admin Settings).
- [ ] **Discounts OFF by design:** confirm no discount input is visible on `/pos` (backend rejects any `discount > 0` with `400 "Discounts are not allowed"`).
- [ ] **Unpriced items hidden from cashier:** items/variants whose price is blank (`NULL`) do not appear on `/pos` until the admin sets a price in **Admin -> Menu**.
- [ ] **Menu prices & availability reviewed:** enter real prices in **Admin -> Menu** for all active items, and confirm the **Sold out** toggle works from **Admin -> Menu** (there is no sold-out toggle on the cashier `/pos` screen).
- [ ] **Restaurant header & footer saved:** confirm restaurant name, address, phone, and receipt footer in **Admin -> Settings**.

## 3. Cashier POS & Order Flows
- [ ] **Delivery defaults to Online payment:** select **Delivery** on `/pos` and confirm payment method automatically switches to **Online** (and still lets the cashier switch manually to **Cash** or **Card**).
- [ ] **Cash received & change:** place a cash order, enter **Cash Received** `>=` total, and verify **Change** is calculated (`received - total`).
- [ ] **Roman Urdu / English note reminder:** confirm item notes and delivery fields remind staff to type Roman Urdu or English (and show the amber warning if Urdu script is typed).
- [ ] **Cancel permission & kitchen cancel slip:** sign in as **cashier** and verify **Cancel Order** / **Undo** are hidden (API returns `403`). Sign in as **admin**, cancel a test order (with reason `<= 200` chars), and verify kitchen cancel slip prints without prices (`## CANCELLED`, `Order #`, table or order type, reason, items).

## 4. Bixolon SRP-350plusIII Hardware Verification
- [ ] **Cashier receipt test (`POST /api/printers/test` & live order):**
  - Centered double-size primary restaurant name + centered bold subtitle, address, and phone.
  - Items aligned cleanly within **42 columns** (`@ Rs X each` shown when `qty > 1`).
  - Bold `TOTAL`, plus bold `Cash Received` & `Change` on paid cash orders (when Cash Received entered).
  - Exactly **one Font B `Gen-Z Tech` credit line** centered at the bottom of the customer receipt only.
  - **No `Serial #` line** anywhere on the customer receipt.
  - Auto-cutter fires cleanly (`CUT_MODE=partial` or `full`, or skipped cleanly if `none`).
- [ ] **Kitchen ticket test:**
  - Prints big `ORDER #`, table / order type, items + deal contents + notes (`NOTE: [non-English text]` if non-ASCII).
  - **No prices**, **no `Serial #` line**, and **no Font B credit line** on kitchen slips.
- [ ] **Cash drawer test:** if an RJ11 drawer is connected (`OPEN_DRAWER=true`), verify it opens on **cashier** slips and does **not** trigger on kitchen-only slips. (If using a manual drawer, keep `OPEN_DRAWER=false`.)

## 5. Shifts, Z-Report, Backups & Reboot
- [ ] **Shift open/close + Z-report:** open a shift with an opening float, check **Close Shift** preview & close Z-report, verify Cash/Card/Online sales and Cash/Card/Online refunds appear cleanly (and printed Z-report lines stay `<= 42` chars). Confirm **Admin -> Sales History** lists the closed Z-report.
- [ ] **Backup in Google Drive folder:** set `BACKUP_DIR` to the Google Drive for desktop synced folder (e.g. `G:\My Drive\restaurant-pos-backups`), click **Admin -> Backup Now**, and verify a non-empty `restaurant_pos_YYYY-MM-DD_HHmm.dump` file appears locally and syncs to Drive.
- [ ] **Scratch-DB restore test:** run the scratch-DB `pg_restore` check in [RESTORE.md](RESTORE.md) and confirm matching row counts for `orders`, `order_items`, `purchases`, `expenses`, `shifts`, and `users`, then drop the scratch DB.
- [ ] **Clean reboot & auto-start check:** set Windows **Sleep = Never**, verify NSSM service `KhanDeraPOS` is `SERVICE_AUTO_START`, reboot Windows, and confirm `/api/health` is `"db": "connected"` and the Chrome `/pos` desktop/startup shortcut loads without manual intervention. *(If any test orders were placed during final hardware verification, reset before opening or keep a clean Day 1 database.)*
