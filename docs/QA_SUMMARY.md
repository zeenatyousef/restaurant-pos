# Khan Dera Restaurant POS — QA Summary (Rounds 1–5, Pre-Go-Live & Udhar Backend)

This document summarizes QA Rounds 1–5, Pre-Go-Live hardening (`fix/pre-go-live`), and the Udhar (Customer Credit) backend feature (`feature/credit-udhar-backend`).

---

## QA Rounds Overview

| Round | Scope | Outcome Summary |
| --- | --- | --- |
| **Round 1** | Initial DB schema, menu seed (`seed_menu.sql`), auth, order placement, reports, and file printing checks | Core schema, API flows, server-side pricing, and 42-col slip generation established. |
| **Round 2** | POS & Admin UI audit (mobile/tablet layout, cart validation, Admin Users, Sales History, reports without console errors) | Responsive cashier/admin flows, role guards (`403` cashier on admin routes), and initial Playwright & Vitest suites added. |
| **Round 3** | Numbered migrations (`001`–`012`) & `npm run migrate` runner (`schema_migrations`, legacy DB baseline detection), Z-report refund policy (`cashRefunds`, `cardRefunds`, cross-shift attribution) | Eliminated double deduction (`openingCash + cashSalesGross - cashRefunds`) and verified fresh DB + legacy DB migration paths. |
| **Round 4** | Online payment return (`013_payment_method_online.sql`), `onlineSales` / `onlineRefunds` Z-report lines, day-accurate `/reports/monthly` with 366-day cap, kitchen cancel slip (`## CANCELLED`, `<= 42` chars, no prices), offline print queue & `MAX_AUTO_RETRIES = 3`, backup & scratch-DB `pg_restore` | Verified API status codes, migration idempotency (`13 recorded, 0 pending`), cross-shift refunds, backup/restore row count parity, and `NODE_ENV=production` `JWT_SECRET >= 32` guard. |
| **Round 5** | Bixolon SRP-350plusIII receipt polish (centered 2x name, bold `Cash Received` / `Change`, Font B `Gen-Z Tech` credit line on customer receipt only, no `Serial #` line, `CUT_MODE=none`, single-printer fallback), `VITE_USE_MOCK === 'true'` default real-backend build, Roman Urdu/English note hint & Urdu-script warning (PR #35), docs consolidation | Audit baseline before pre-go-live fixes: backend `npm test` `13`, `bun:test` suites (`tests/` + `src/` = `45` total: `13` + `32`), frontend Vitest `27`, Playwright `21`. |
| **Pre-Go-Live Hardening** | Cashier/admin rules on `PATCH /orders/:id/payment` (`403` on paid edits, `'refunded'` -> `400`), unconditional `403` on `POST /auth/signup` when `ALLOW_SIGNUP=false`, migration `014_one_open_shift.sql` (`uq_shifts_one_open` + `23505` handling), order bounds (`qty` `1..1000`, `amount_received <= 10000000`, `notes <= 500`, `customer_name <= 120`, `delivery_address <= 300`, `table_no <= 20`), generic `/api/health` DB error in production, per-IP+username `POST /auth/login` rate limit (`10` fails / `5 min` -> `429` for `5 min`, reset on success, disabled under `NODE_ENV=test`), admin-only `PATCH /menu-items/:id/availability`, and updated operational docs | All automated unit, printing, frontend, migration (`001`–`014`), and live temp-DB API/restore regression checks passed. |
| **Udhar (Customer Credit) Backend** | Migration `015_customer_credit.sql` (`customers`, `customer_payments`, `'credit'` payment method, `orders.customer_id`), dynamic customer balance & `credit_limit` enforcement, recovery payments & open-shift-only admin void, RBAC, Z-report `creditSales` & `creditRecoveriesCash/Card/Online`, `GET /api/reports/credit`, `credit_ledger` CSV export, `payment_method=credit` filter, and updated docs | All `26/26` backend tests, `32/32` printing/config tests (Node shim), migrations `001`–`015` (fresh DB & `restaurant_pos_test` copy), and live temp-DB E2E + `pg_dump`/`pg_restore` checks passed. *(Frontend UI & print templates untouched; pending follow-up PRs.)* |

---

## Latest Verified Automated Test Counts (`feature/credit-udhar-backend`)

| Suite | Command | Result | Scope / Notes |
| --- | --- | --- | --- |
| **Migrations (`001`–`015`)** | `cd backend && node scripts/migrate.js --status` / `node scripts/migrate.js` | **15 recorded, 0 pending** | Verified on a fresh temporary DB (`schema.sql` + `seed_menu.sql`) and a copy of `restaurant_pos_test` (rerun applied `0` on both). |
| **Backend Node Tests (`backend/tests/*.test.js`)** | `cd backend && npm test` | **26 / 26 passed** | Includes `customers.test.js`, `creditOrders.test.js`, `shiftsCredit.test.js`, `reportsCredit.test.js`, `menuAvailability.test.js`, `ordersPayment.test.js`, `authSignup.test.js`, `shiftsOpenConcurrency.test.js`, `ordersValidation.test.js`, `health.test.js`, `loginRateLimit.test.js`, `receiptTemplate.test.js`, and `zReportRefunds.test.js`. |
| **Backend Printing & Config Suites (`backend/src/**/*.test.js`)** | `cd backend && npm run test:printing` (`bun test`) | **32 / 32 passed (8 suites across 5 files)** | Verified under **Node v22.14.0 via an ESM `bun:test` shim** (`config.test.js` 3, `escpos.test.js` 7, `printers.test.js` 5, `cancelSlip.test.js` 3, `receipt.test.js` 14; combined with `backend/tests/` = `58` total backend tests). *(Native `bun` CLI was not installed in this Windows test environment.)* |
| **Live Temp-DB Udhar & Restore E2E** | Node E2E regression script against fresh temp PostgreSQL 18.3 DB (`001`–`015`) + live production backend | **PASS (`LIVE_MIGRATE`, `REGRESSION_ORDERS`, `LIVE_UDHAR_E2E`, `LIVE_BACKUP_RESTORE`)** | Verified auth/RBAC, server totals, discount `400`, Urdu customer `عمر فاروق`, `credit_limit`, cancel `was_paid=false`, cash/online/voided-card recoveries, live Z-report preview vs close parity, closed-shift void `400`, `/reports/credit`, `/reports/sales?payment_method=credit`, `credit_ledger` CSV, and `pg_dump`/`pg_restore` row count parity across all 8 core tables (`orders`, `order_items`, `purchases`, `expenses`, `shifts`, `users`, `customers`, `customer_payments`). |

---

## Manual Hardware & On-Site Verification (`MANUAL-TODO`)

The following items require physical devices/environment on the restaurant Windows PC and are tracked in [GO_LIVE_CHECKLIST.md](GO_LIVE_CHECKLIST.md):
1. Physical **Bixolon SRP-350plusIII** slip output: centered 2x restaurant name, bold `TOTAL` / `Cash Received` / `Change`, single Font B `Gen-Z Tech` credit line on customer receipt only, paper cut (`CUT_MODE`), and kitchen slip without prices. *(Cash drawer is manual with `OPEN_DRAWER=false`, so no electronic drawer-kick test applies.)*
2. **Google Drive for desktop** automatic cloud sync of `.dump` backups from `BACKUP_DIR`.
3. **Clean Windows reboot** auto-start test (NSSM `KhanDeraPOS` service + Chrome `/pos` desktop/startup shortcut).
