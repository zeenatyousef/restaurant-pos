# Khan Dera Restaurant POS — Go-Live Checklist

Complete every item below on the restaurant Windows PC before handover. See [DEPLOYMENT.md](DEPLOYMENT.md) for setup commands and [BUSINESS_RULES.md](BUSINESS_RULES.md) for rule details.

---

## 1. Clean Database, Accounts & Production Env
- [ ] **Clean go-live DB (zero test data):** created `restaurant_pos` and ran `docs/schema.sql` -> `docs/seed_menu.sql` -> `cd backend && npm run migrate`. Confirm `npm run migrate -- --status` shows **all migrations recorded, 0 pending**, and `orders`, `shifts`, `purchases`, `expenses`, `customers`, and `customer_payments` have `0` test rows.
- [ ] **Real user accounts created:** created primary **admin**, backup **admin**, and **cashier** accounts via `npm run create-user` (or **Admin -> Users**), all with strong passwords (`>= 8` characters). No temporary test passwords remain.
- [ ] **Production security settings:** `backend/.env` has `NODE_ENV=production`, `ALLOW_SIGNUP=false`, and a random `JWT_SECRET` of at least 32 characters (`POST /api/auth/signup` returns `403` even from `127.0.0.1`).
- [ ] **Real backend frontend build:** `frontend/dist/index.html` was built with `VITE_USE_MOCK` unset or `'false'` (never `'true'`), and `http://localhost:4000/api/health` returns `"ok": true, "db": "connected"`.

## 2. Admin Settings & Menu Setup
- [ ] **Go-live defaults:** Auto-print **OFF** (`auto_print = false`; receipt and kitchen ticket are printed manually with the buttons); Udhar **ON** (`allow_credit = true`); `tax_percent = 0` and `service_charge_percent = 0`; real prices set; `PRINT_WIDTH_DOTS=` left **blank** (set `512` only if the real print is narrow; `576` is only for 203 dpi `SRP-352plusIII`); `SLIP_WIDTH=` left **blank** for default `42` chars (for **HPRT TP801**, if `PRINT_WIDTH_DOTS` does not work, set `SLIP_WIDTH=32`).
- [ ] **Confirm printer model sticker (`SRP-350plusIII` vs `SRP-352plusIII`):** one Bixolon SRP-350plusIII (`KITCHEN_PRINTER` blank = fallback warning is normal), `OPEN_DRAWER=false`, backup sync to Google Drive, and reboot auto-start check.
- [ ] **Cashier cart total must equal the printed receipt total:** place a `dine_in`, `takeaway`, and `delivery` order with tax/service/delivery set and compare (`service_charge` applies to `dine_in` only).
- [ ] **Udhar ON at go-live (default in code is OFF):** turn `allow_credit` **ON** (`true`) in **Admin -> Settings**.
- [ ] **Discounts OFF by design:** confirm no discount input is visible on `/pos` (backend rejects any `discount > 0` with `400 "Discounts are not allowed"`).
- [ ] **Unpriced items hidden from cashier:** items/variants whose price is blank (`NULL`) do not appear on `/pos` until the admin sets a price in **Admin -> Menu**.
- [ ] **Menu prices & availability reviewed:** enter real prices in **Admin -> Menu** for all active items, and confirm the **Sold out** toggle is admin-only (UI is on **Admin -> Menu** only, and both `PATCH /api/menu-items/:id/availability` and `PUT /api/deals/:id` enforce `admin` role, returning `403` for cashiers).
- [ ] **Restaurant header & footer saved:** confirm restaurant name, address, phone, and receipt footer in **Admin -> Settings**.

## 3. Cashier POS & Order Flows
- [ ] **Delivery defaults to Online payment:** select **Delivery** on `/pos` and confirm payment method automatically switches to **Online** (and still lets the cashier switch manually to **Cash** or **Card**).
- [ ] **Cashier payment update rule:** confirm a cashier can mark an **unpaid** order as `paid` (`200`), and **cannot** modify an already-paid order (`403`; admin only).
- [ ] **Cash received & change:** place a cash order, enter **Cash Received** `>=` total, and verify **Change** is calculated (`received - total`).
- [ ] **Roman Urdu / English note reminder:** confirm item notes and delivery fields remind staff to type Roman Urdu or English (and show the amber warning if Urdu script is typed, since 80mm printers replace non-ASCII script).
- [ ] **Cancel permission & kitchen cancel slip:** sign in as **cashier** and verify **Cancel Order** / **Undo** are hidden (API returns `403`). Sign in as **admin**, cancel a test order (with reason `<= 200` chars), and verify kitchen cancel slip prints without prices (`## CANCELLED`, `Order #`, table or order type, time, reason, items).

## 4. Bixolon SRP-350plusIII Hardware Verification
- [ ] **Cashier receipt test (`POST /api/printers/test` & live order):**
- [ ] **Set Auto-print OFF at go-live (default in code is ON):** set `auto_print` to `false` in **Admin -> Settings** and test manual **Print Receipt** / **Print Kitchen Ticket** (`POST /api/orders/:id/print`) on the real Bixolon.
  - Centered double-size primary restaurant name + centered bold subtitle, address, and phone.
  - Items aligned cleanly within **42 columns** (`@ Rs X each` shown when `qty > 1`).
  - Bold `TOTAL`, plus bold `Cash Received` & `Change` on paid cash orders (when Cash Received entered).
  - Exactly **one Font B `Gen-Z Tech` credit line** centered at the bottom of the customer receipt only.
  - **No `Serial #` line** anywhere on the customer receipt.
  - Auto-cutter fires cleanly (`CUT_MODE=partial` or `full`, or skipped cleanly if `none`).
- [ ] **Kitchen ticket test (exact content):**
  - Prints `*** KITCHEN ORDER TICKET ***`, big `ORDER #<no>`, `DINE-IN | TABLE <table_no>` (or `TAKEAWAY`/`DELIVERY`) + date/time, delivery details (or `Guest:`), `QTY ITEM` list with `deal_items`, and `NOTE:` / `ORDER NOTE:` (`[non-English text]` for Urdu-only).
  - **No prices**, **no `Serial #` line**, and **no Font B credit line** on kitchen slips.
- [ ] **Cash drawer (`OPEN_DRAWER=false`):** confirm the restaurant's **manual** cash drawer opens smoothly with its key/latch (no electronic RJ11 drawer-kick test required unless hardware is upgraded later).

## 5. Shifts, Z-Report, Backups & Reboot
- [ ] **Customer credit (Udhar) & recovery flow verified:** confirm admin can create/update/deactivate customers and set `credit_limit`, cashier can create customers with `name` + `phone` (`POST /api/customers`, `credit_limit` rejected with `400`), view balances (`GET /api/customers`), place a `credit` order (`unpaid`, respects `credit_limit`), overpayment is rejected (`400`), cash/card/online recoveries update customer balance, and Z-report includes `creditSales` plus `creditRecoveriesCash/Card/Online` (adding only cash recoveries to `expectedCash`).
- [ ] **Shift open/close + Z-report:** open a shift with an opening float, check **Close Shift** preview & close Z-report, verify Cash/Card/Online/Credit sales, Cash/Card/Online refunds, and Credit Recoveries appear cleanly (and printed Z-report lines stay `<= 42` chars). Confirm **Admin -> Sales History** lists the closed Z-report. (Shift cannot be closed while unpaid non-credit orders exist.)
- [ ] **Backup in Google Drive folder:** set `BACKUP_DIR` to the Google Drive for desktop synced folder (e.g. `G:\My Drive\restaurant-pos-backups`), click **Admin -> Backup Now**, and verify a non-empty `restaurant_pos_YYYY-MM-DD_HHmm.dump` file appears locally and syncs to Drive.
- [ ] **Scratch-DB restore test:** run the scratch-DB `pg_restore` check in [RESTORE.md](RESTORE.md) and confirm matching row counts for `orders`, `order_items`, `purchases`, `expenses`, `shifts`, `users`, `customers`, and `customer_payments`, then drop the scratch DB.
- [ ] **Clean reboot & auto-start check:** set Windows **Sleep = Never**, verify NSSM service `KhanDeraPOS` is `SERVICE_AUTO_START` (with `backend\logs\` folder created), reboot Windows, and confirm `/api/health` is `"db": "connected"` and the Chrome `/pos` desktop/startup shortcut loads without manual intervention.
