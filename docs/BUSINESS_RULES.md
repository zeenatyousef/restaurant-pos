# Khan Dera Restaurant POS — Enforced Business Rules

Every rule below is verified against the codebase (`backend/src/` and `frontend/src/`).

---

## 1. Authentication & Role-Based Access
- **Password policy:** All roles (`admin` and `cashier`) require a password of **at least 8 characters** (`validatePasswordForRole` in `backend/src/utils/helpers.js`). Usernames are matched case-insensitively (`lower(username)`).
- **Session revocation:** Every authenticated request checks PostgreSQL for `is_active = TRUE` and matching `token_version`. Changing or resetting a password or deactivating an account invalidates old JWTs immediately.
- **Role boundaries:**
  - `cashier`: can view menu, place orders, update payment on non-cancelled orders, request reprints, and open/close shared shifts (`GET /api/shifts`, `POST /api/shifts/open`, `POST /api/shifts/close`). Cannot cancel orders (`403`), cannot delete purchases/expenses (`403`), and cannot access admin reports, user management, settings, or backups (`403`).
  - `admin`: full POS + `/admin` access (menu/price management, order cancellation, purchase/expense deletion, reports, Z-report history, users, settings, manual backup).
  - *Sold-out toggle note:* In the frontend UI, sold-out controls exist only on **Admin -> Menu** (`frontend/src/pages/admin/MenuPage.jsx`). At the backend API level, `PATCH /api/menu-items/:id/availability` permits `admin` and `cashier` while `PUT /api/deals/:id` requires `admin`.

## 2. Menu, Pricing & Discounts
- **Server-side pricing:** `POST /api/orders` always reads prices from `menu_item_variants.price` and `deals.price`; any client-supplied `unit_price` is ignored.
- **Unpriced items (`price IS NULL`):** Hidden from the cashier `/pos` menu (`MenuScreen` filters them out) and rejected by `POST /api/orders` (`400`).
- **Unavailable / archived items:** Orders containing archived items or unavailable items/variants/deals are rejected (`400`).
- **Discounts are OFF:** Passing any `discount > 0` to `POST /api/orders` is rejected with `400` (`"Discounts are not allowed"`).
- **Default settings:** `docs/schema.sql` seeds `tax_percent = '0'`, `service_charge_percent = '0'`, and `delivery_charge = '0'` until changed by an admin in Settings.

## 3. Payment Methods & Cash Tender
- **Valid methods:** `cash`, `card`, `online` (or `null`/empty -> `'unpaid'`). Any other value in `POST /api/orders`, `PATCH /api/orders/:id/payment`, `GET /api/orders?payment_method=...`, or `GET /api/reports/export` fails with `400` (`"payment_method must be one of: cash, card, online, or null"`). `GET /api/orders?payment_method=unpaid` filters unpaid orders.
- **Delivery default:** Switching order type to **Delivery** in `/pos` defaults the payment method selector to **Online** (`PosPage.jsx`), which the cashier can override if needed.
- **`amount_received` rule:** Validated and stored **only for paid `cash` orders**.
  - For paid `cash`: if provided, `amount_received < total` returns `400`.
  - For `card`, `online`, or `unpaid`: `amount_received` is forced to `null` (not stored).

## 4. Order Placement, Printing Queue & Reliability
- **Order always saved even if printing fails:** `POST /api/orders` inserts the order, `order_items`, and two `print_jobs` (`cashier`, `kitchen`) inside a single DB transaction (`withTransaction`), commits, and wakes the print worker asynchronously. A printer offline/network timeout only marks the `print_jobs` row `failed`.
- **Print job statuses & retries (`backend/src/printing/worker.js`):**
  - Statuses: `pending`, `printing`, `printed`, `failed`, `cancelled`.
  - Poll interval: `2000ms` (batch size `5`). Stuck `'printing'` jobs reset to `'pending'` on backend startup.
  - Auto-retry backoff: `10s * retries`, up to **`MAX_AUTO_RETRIES = 3`**. After 3 failures, manual retry from POS/Admin is required. Retrying a `cancelled` job returns `400`.
- **Thermal slip layout rules (80mm / 42 columns):**
  - **Customer receipt (`receipt.js`):** centered double-size primary name, centered bold subtitle/address/phone, `qty > 1` shows `@ Rs X each`, bold `TOTAL`, bold `Cash Received` & `Change` (only on paid cash orders with amount entered), unpaid orders omit payment/status lines, single centered Font B `Gen-Z Tech` credit line at the bottom of the customer receipt only, **no `Serial #` line**.
  - **Kitchen ticket (`kitchenTicket.js`) & Cancel slip (`cancelSlip.js`):** **no prices**, **no `Serial #` line**, **no Font B credit line**. Deal contents (`deal_items`) print under the deal line.
  - **Urdu / non-ASCII handling:** `escpos.js` replaces non-ASCII characters with `?`. `kitchenTicket.js` prints `NOTE: [non-English text]` for Urdu-only notes, and `CartPanel.jsx` warns cashiers when non-printable Urdu script is entered so they write Roman Urdu or English.
  - **Cash drawer kick (`shouldOpenDrawer`):** Fires **only** for `cashier` slips when `OPEN_DRAWER=true`, never for `kitchen` slips.

## 5. Order Cancellation Flow
- **Admin only:** Only `admin` can set `status = 'cancelled'` via `PATCH /api/orders/:id/status` (`403` for cashiers). Already cancelled orders cannot be modified (`400`).
- **Reason & audit trail:** Optional `reason` up to **`200` characters** (`> 200` -> `400`), saved in `orders.cancellation_reason` and `audit_log` (`action = 'order.status'`).
- **Refund & shift attribution:** `payment_status` stays `'paid'` if already paid; the cancel response includes `was_paid` (`true` or `false`). `cancelled_at = now()` and `cancelled_shift_id` (current open shift) are recorded.
- **Print job handling on cancel:** Existing `'order'` jobs still `'pending'` or `'failed'` are marked `status = 'cancelled'` (`last_error = 'order cancelled'`), while `'printing'` / `'printed'` jobs are untouched. A new `'kitchen'` print job with `job_type = 'cancel'` is queued (`buildCancelSlip` prints `## CANCELLED`, order `#`, table or order type, time, reason if present, and item quantities without prices).

## 6. Shifts & Z-Report Math (`backend/src/utils/zReportMath.js`)
- **Single open shift workflow:** Cashiers/admins open and close shared shifts (`GET /api/shifts/preview`, `POST /api/shifts/open`, `POST /api/shifts/close`). Attempting to close an already-closed shift returns `400`.
- **Policy assumption flag:** `COUNT_CANCELLED_PAID_AS_REFUND = true` (pending final client confirmation on whether cash is always returned on cancelled paid orders; flip to `false` if not).
- **Consistent non-double-deducting formula:**
  - `salesTotal`: non-cancelled orders created in the shift (`cancelled` orders excluded).
  - `cashSalesGross`: all paid/refunded `cash` orders created in the shift (including ones later cancelled, so `cashRefunds` deducts from the right baseline without double-counting).
  - `cashRefunds`, `cardRefunds`, `onlineRefunds`: cancelled paid (or `'refunded'`) orders attributed to the shift in which they were **cancelled** (`cancelled_shift_id` — cross-shift safe: a Shift 1 order cancelled in Shift 2 deducts from Shift 2's drawer).
  - **`expectedCash = openingCash + cashSalesGross - cashRefunds`**.
  - `cardRefunds` and `onlineRefunds` are displayed separately on the Z-report and **never subtracted from `expectedCash`**.

## 7. Reports & CSV Exports (`backend/src/routes/reports.js`)
- **Cancelled exclusion:** Cancelled orders (`status <> 'cancelled'`) are excluded from `/api/reports/sales`, `/api/reports/monthly`, `/api/reports/export` sales totals/CSVs (unless filtered/status-listed cleanly by `v_daily_sales`, `v_item_sales`, `v_monthly_summary`), and daily/top-item summaries.
- **Day-accurate monthly ranges:** `GET /api/reports/monthly` and `GET /api/reports/purchase-items` support inclusive `from`/`to` (`YYYY-MM-DD`) and `?month=YYYY-MM`. Validation requires valid dates, `from <= to`, and at most **`366` days** (`400` otherwise). When `from`/`to` are omitted on `/reports/monthly`, all months matching `v_monthly_summary` are returned.
- **Exports:** `GET /api/reports/export?type=sales` accepts `payment_method` (`cash|card|online`) and outputs UTF-8 BOM CSV including the `payment_method` column.
