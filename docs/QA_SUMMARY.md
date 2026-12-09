# Khan Dera Restaurant POS — QA Summary (Rounds 1–5)

This document summarizes the five QA rounds conducted on the Khan Dera POS repository and records the exact automated test results verified on `main` (`07adab8`).

---

## QA Rounds Overview

| Round | Scope | Outcome Summary |
| --- | --- | --- |
| **Round 1** | Initial DB schema, menu seed (`seed_menu.sql`), auth, order placement, reports, and Windows/network file printing checks | Core schema, API flows, server-side pricing, and 42-col slip generation established. |
| **Round 2** | POS & Admin UI audit (mobile/tablet layout, cart validation, Admin Users, Sales History, reports without console errors) | Responsive cashier/admin flows, role guards (`403` cashier on admin routes), and initial Playwright & Vitest suites added. |
| **Round 3** | Numbered migrations (`001`–`012`) & `npm run migrate` runner (`schema_migrations`, legacy DB baseline detection), Z-report refund policy (`cashRefunds`, `cardRefunds`, cross-shift attribution) | Eliminated double deduction (`openingCash + cashSalesGross - cashRefunds`) and verified fresh DB + legacy DB migration paths. |
| **Round 4** | Online payment return (`013_payment_method_online.sql`), `onlineSales` / `onlineRefunds` Z-report lines, day-accurate `/reports/monthly` with 366-day cap, kitchen cancel slip (`## CANCELLED`, `<= 42` chars, no prices), offline print queue & `MAX_AUTO_RETRIES = 3`, backup & scratch-DB `pg_restore` | Verified API status codes, migration idempotency (`13 recorded, 0 pending`), cross-shift refunds, backup/restore row count parity, and `NODE_ENV=production` `JWT_SECRET >= 32` guard. |
| **Round 5 & Final Check** | Bixolon SRP-350plusIII receipt polish (centered 2x name, bold `Cash Received` / `Change`, Font B `Gen-Z Tech` credit line on customer receipt only, no `Serial #` line, `CUT_MODE=none`, single-printer fallback), `VITE_USE_MOCK === 'true'` real-backend default build, Roman Urdu/English note hint & Urdu-script warning (PR #35), final docs audit | All code & test suites verified on `07adab8` (see exact counts below). Physical printer hardware, RJ11 drawer kick, Google Drive sync, and clean PC reboot remain manual on-site checks. |

---

## Latest Verified Automated Test Counts (`main` at `07adab8`)

| Suite | Command | Result | Scope / Notes |
| --- | --- | --- | --- |
| **Migrations** | `cd backend && npm run migrate -- --status` / `npm run migrate` | **13 recorded, 0 pending** | Verified in QA Round 4/5 across empty fresh DB (`schema.sql` + `seed_menu.sql`) and legacy copy DB; second run is a no-op. (`001`–`013` in `docs/migrations/`). |
| **Backend Unit & Z-Report/Receipt Tests** | `cd backend && npm test` (`node --test tests/*.test.js`) | **13 / 13 passed** | `receiptTemplate.test.js` & `zReportRefunds.test.js` (cash/card/online, cross-shift refunds, `<= 42` char slips, Font B credit line, omitted `Serial #`). |
| **Backend Printing & Config Suites** | `cd backend && npm run test:printing` (`bun test`) | **32 / 32 passed (8 suites)** | Verified under **Node v22.14.0 via an ESM `bun:test` shim** covering `src/config.test.js`, `src/printing/escpos.test.js`, `src/printing/printers.test.js`, `src/printing/templates/cancelSlip.test.js`, and `src/printing/templates/receipt.test.js`. *(Native `bun` CLI was not installed in this Windows test environment, so `npm run test:printing` itself was not executed directly.)* |
| **Frontend Unit & Component Tests** | `cd frontend && npm test` (`vitest run`) | **27 / 27 passed (7 files)** | `cartValidation` (7), `menuVisibility` (5), `zReportCard` (5), `posHeaderAndOnline` (3), `noteHintWarning` (3), `apiDate` (3), `salesHistorySerial` (1). |
| **Frontend End-to-End Tests** | `cd frontend && npm run test:e2e` (`playwright test`) | **21 / 21 passed** | Chromium specs `e2e/pos-and-admin.spec.js` (16) and `e2e/pos-audit.spec.js` (5) running in `VITE_USE_MOCK=true` mock mode. |

---

## Manual Hardware & On-Site Verification (`MANUAL-TODO`)

The following items require physical devices/environment on the restaurant Windows PC and are included as sign-off ticks in [GO_LIVE_CHECKLIST.md](GO_LIVE_CHECKLIST.md):
1. Physical **Bixolon SRP-350plusIII** USB (and optional LAN) slip output: centered 2x restaurant name, bold `TOTAL` / `Cash Received` / `Change`, single Font B `Gen-Z Tech` credit line on customer receipt only, paper cut (`CUT_MODE`), and kitchen slip without prices.
2. RJ11 **cash drawer** kick (`OPEN_DRAWER=true` opens drawer on cashier slips only, never kitchen slips).
3. **Google Drive for desktop** automatic cloud sync of `.dump` backups from `BACKUP_DIR`.
4. **Clean Windows reboot** auto-start test (NSSM `KhanDeraPOS` service + Chrome `/pos` desktop/startup shortcut).
