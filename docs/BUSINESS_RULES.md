# Khan Dera Restaurant POS — Enforced Business Rules

Every rule below is verified against the codebase (`backend/src/`, `docs/migrations/`, and `frontend/src/`).

---

## 1. Authentication, Signup & Rate Limiting
- **Password policy:** All roles (`admin` and `cashier`) require a password of **at least 8 characters** (`validatePasswordForRole` in `backend/src/utils/helpers.js`). Usernames are matched case-insensitively (`lower(username)`).
- **Session revocation:** Every authenticated request checks PostgreSQL for `is_active = TRUE` and matching `token_version`. Changing or resetting a password or deactivating an account invalidates old JWTs immediately.
- **Public signup (`POST /api/auth/signup`):** Unconditionally returns **`403`** whenever `ALLOW_SIGNUP=false` (even from `127.0.0.1` / `::1`). Production keeps `ALLOW_SIGNUP=false`.
- **Login rate limit (`POST /api/auth/login`):** In-memory per **IP + username** limiter (`backend/src/utils/loginRateLimiter.js`): after **10 failed attempts** within 5 minutes, returns **`429`** (`"Too many failed login attempts. Please try again in 5 minutes."`) for **5 minutes**. A successful login resets the counter. Disabled under `NODE_ENV=test`.
- **Health endpoint (`GET /api/health`):** In `NODE_ENV=production`, DB failures return a generic `"Database connection failed"` error (no raw driver error text).

## 2. Role Boundaries (`admin` vs `cashier`)
- `cashier`: can view menu, place orders (including `credit` / Udhar orders for active customers), mark orders `completed`, mark **unpaid non-credit** orders as `paid`, view customer list and statements (`GET /api/customers`, `GET /api/customers/:id`), create customers with `name` + `phone` only (`POST /api/customers`, `credit_limit` -> `400 "Only admin can set a credit limit"`), record customer credit recoveries (`POST /api/customers/:id/payments`), reprint slips, retry failed print jobs, and open/close shared register shifts. Cannot edit/deactivate customers or set `credit_limit` (`403`), cannot void customer payments (`403`), cannot cancel orders (`403`), cannot modify already-paid orders (`403`), cannot delete purchases/expenses (`403`), and cannot access admin reports (including credit aging/ledger), user management, settings, or backups (`403`).
- `admin`: full POS + `/admin` access.
- *Sold-out toggle note:* UI exposes sold-out toggles only on **Admin -> Menu** (`MenuPage.jsx`). At the API level, `PATCH /api/menu-items/:id/availability` accepts `admin` and `cashier`, while `PUT /api/deals/:id` requires `admin`.

## 3. Menu Pricing, Discounts & Input Limits
- **Server-side pricing:** `POST /api/orders` reads prices exclusively from `menu_item_variants.price` and `deals.price`; client `unit_price` is ignored.
- **Unpriced & unavailable items:** Items/variants with `price IS NULL` are hidden on `/pos` (`MenuScreen`) and rejected by `POST /api/orders` (`400`). Archived or unavailable items/variants/deals are rejected (`400`).
- **Discounts are OFF:** Any `discount > 0` returns `400` (`"Discounts are not allowed"`).
- **Default tax, charges & switches:** `docs/schema.sql` seeds `tax_percent = '0'`, `service_charge_percent = '0'`, and `delivery_charge = '0'` until updated by an admin. Service charge applies to **`dine_in` only** (`takeaway` and `delivery` get `0`), tax applies to all order types, and `delivery_charge` applies to `delivery` only. `allow_credit` defaults to **`false`** (OFF) and `auto_print` defaults to **`true`** (ON) in code when missing; admins toggle them via `PUT /api/settings`, and any authenticated user can read `{ "allow_credit": boolean, "tax_percent": number, "service_charge_percent": number, "delivery_charge": number, "auto_print": boolean }` via `GET /api/settings/public` (missing/invalid/negative rates default to `0`). When `allow_credit` is `false`, `POST /api/orders` with `payment_method = 'credit'` returns `400` (`"Udhar (credit) is turned off"`).
- **Input bounds (`POST /api/orders`, and `PATCH /api/orders/:id/payment` for `amount_received`):**
  - `qty`: integer `1..1000`
  - `amount_received`: non-negative number `<= 10000000`
  - `notes` (order-level & item-level): `<= 500` characters (Urdu UTF-8 text saves cleanly)
  - `customer_name`: `<= 120` characters
  - `delivery_address`: `<= 300` characters
  - `table_no`: `<= 20` characters
  - Violations return `400`, never `500`.

## 4. Payment Methods, `PATCH /orders/:id/payment`, Udhar (`credit`) & `amount_received`
- **Valid methods:** `cash`, `card`, `online`, `credit` (or `null`/empty -> `'unpaid'` on order creation). Invalid values return `400` (`"payment_method must be one of: cash, card, online, credit, or null"`). Switching to **Delivery** on `/pos` defaults payment method to **Online**.
- **`PATCH /api/orders/:id/payment` rules:**
  - **Credit orders excluded:** Any existing `'credit'` order returns **`400`** (`"Credit orders are settled through customer payments"`), and switching an unpaid order to `'credit'` returns **`400`** (`"Cannot switch an order to credit through this endpoint"`).
  - **Cashier:** may **only** move an `'unpaid'` non-credit order to `'paid'` (with `payment_method` in `cash|card|online` + `amount_received` rules). Modifying any already-paid order (`paid -> unpaid`, changing method, etc.) or keeping `'unpaid'` returns **`403`**.
  - **Admin:** may update a paid non-credit order's `payment_method` (`cash|card|online`) and switch `paid <-> unpaid` (`200`).
  - **Everyone (admin & cashier):** setting `payment_status: 'refunded'` through this endpoint returns **`400`** (`"payment_status must be one of: paid, unpaid"`). Refunds happen only via the cancel flow.
- **`amount_received` rule:** Validated (`>= total` when sent, `<= 10000000`) and stored **only for paid `cash` orders**. For `card`, `online`, `credit`, or `unpaid`, stored as `null`.

## 5. Customer Credit (Udhar) Rules (`customers`, `customer_payments`, `015_customer_credit.sql`)
- **Credit orders (`payment_method = 'credit'`):** Saved with `payment_status = 'unpaid'`, `amount_received = null`, and a required active `customer_id` (`400` `"customer_id is required for credit orders"`, `"Customer not found"`, or `"Customer account is inactive"`; passing `customer_id` on non-credit orders returns `400` `"customer_id is only allowed for credit orders"`). Order responses join `customer_name` from `customers`.
- **Never-stored ledger balance:** Balance is computed dynamically (`balance = SUM(non-cancelled credit order totals) - SUM(non-voided customer payments)`), rounded to 2 decimals.
- **Customer input & uniqueness limits:** `name` `1..120` chars (Urdu UTF-8 supported); `phone` `7..20` chars matching digits/`+`/`-`/space (must contain a digit), unique across active customers (`409` `"An active customer with this phone number already exists"`); `credit_limit` (`0` -> `null` = unlimited, otherwise `> 0 && <= 10000000`). Payment `amount > 0 && <= 10000000`, `method` in `cash|card|online`, `note <= 200` chars.
- **Audit trail (`audit_log`):** Records `customer.create`, `customer.update`, `customer.deactivate`, `order.credit`, `customer_payment.create`, and `customer_payment.void`.
- **Client Policy Assumptions (every rule below is an assumption pending client confirmation):**
  1. **Credit limit enforcement (assumption pending client confirmation):** Creating a `credit` order that would push `balance + order.total > credit_limit` returns **`400`** (`"Credit limit exceeded for ..."`). Cashiers cannot override; only an admin can raise `credit_limit` (`NULL`/`0` = no limit).
  2. **No overpayment / advance balance in v1 (assumption pending client confirmation):** `POST /api/customers/:id/payments` rejects `amount > current balance` (`400`, or `400 "Customer has no remaining balance to collect"` when balance is `0`).
  3. **Same-shift void only (assumption pending client confirmation):** `POST /api/customers/payments/:paymentId/void` is admin-only (`403` cashier) and permitted **only** if the payment belongs to the **current open shift** (otherwise `400 "Payment belongs to a closed shift"`).
  4. **Customer deactivation with balance (assumption pending client confirmation):** Admins may deactivate (`is_active = false`) a customer who still has a non-zero balance; new `credit` orders are blocked (`400`), while existing balance remains collectable via `POST /api/customers/:id/payments`.
  5. **Udhar & Z-report / cancellation accounting (assumption pending client confirmation):** Credit sales count in net `salesTotal` (`non-cancelled` orders) without touching the cash drawer; cash recoveries (`creditRecoveriesCash`) add to `expectedCash` when collected (`card`/`online` recoveries do not); voided payments are excluded; and cancelling a credit order sets `was_paid: false` with no refund while automatically lowering the customer balance (alongside `COUNT_CANCELLED_PAID_AS_REFUND = true`).

## 6. Order Persistence, Cancellation & Thermal Printing
- **Auto-print vs manual print (`auto_print`, `POST /api/orders/:id/print`):** When `auto_print` is `true` (default), `POST /api/orders` inserts `cashier` + `kitchen` `print_jobs` (`printing: 'auto'`). When `auto_print` is `false`, `POST /api/orders` saves the order with `0` `print_jobs` (`printing: 'manual'`, no cash-drawer pulse). Staff (`admin` + `cashier`) trigger manual printing via `POST /api/orders/:id/print` (`{ "target": "receipt" | "kitchen" }`): server sets `is_reprint = true` only if a `'printed'` `'order'` job already exists for that order + target; duplicate clicks while `'pending'`/`'printing'` return `200` `"already queued"`; cancelled orders return `400` `"Cancelled orders cannot be printed"`.
- **Order `print_status`:** `GET /api/orders` and `GET /api/orders/:id` include `print_status: { receipt: <s>, kitchen: <s> }` (`not_printed`, `queued`, `printing`, `printed`, `failed`, ignoring `'cancelled'` jobs) computed in batch without N+1 queries.
- **Cancellation flow (`PATCH /api/orders/:id/status`):** Admin-only (`403` for cashiers). Optional `reason <= 200` chars saved on `orders` and `audit_log`. Records `cancelled_at = now()` and `cancelled_shift_id`, keeps `payment_status` as `'paid'` if paid, returns `was_paid` and `kitchen_cancel_slip_queued`, marks pending/failed `'order'` print jobs `'cancelled'`, and queues a kitchen `'cancel'` slip (`buildCancelSlip`) **only if** a kitchen `'order'` job already has status `'printed'` or `'printing'`.
- **Thermal slip rules (42 cols, 80mm):**
  - Customer receipt: centered 2x name, `@ Rs X each` when `qty > 1`, bold `TOTAL` / `Cash Received` / `Change`, unpaid orders omit payment/status lines, one centered Font B `Gen-Z Tech` credit line on customer receipt only, **no `Serial #` line**.
  - Kitchen ticket & cancel slip: **no prices**, **no `Serial #`**, **no Font B credit line**.
  - Non-ASCII script: `escpos.js` turns non-ASCII into `?`, `kitchenTicket.js` prints `NOTE: [non-English text]` for Urdu-only notes, and `/pos` (`CartPanel.jsx`) displays a Roman Urdu/English hint and amber warning when Urdu script is typed.
  - Drawer kick (`shouldOpenDrawer`): fires only on `cashier` slips when `OPEN_DRAWER=true` (kept `false` for manual drawers).

## 7. Shifts, Z-Report Math & Reports
- **One open shift at a time:** Enforced in PostgreSQL by partial unique index `uq_shifts_one_open` (`docs/migrations/014_one_open_shift.sql`); concurrent `POST /shifts/open` returns `400` `"A shift is already open"`, and `getOrCreateOpenShift` recovers via savepoint. Customer credit recovery payments also attach to the current open shift via `getOrCreateOpenShift`. Closed shifts cannot close twice (`400`).
- **Z-report math (`zReportMath.js`):** **`COUNT_CANCELLED_PAID_AS_REFUND = true`** (assumption pending client confirmation). Net `salesTotal` includes `creditSales` (non-cancelled `credit` orders), while `expectedCash = openingCash + cashSalesGross + creditRecoveriesCash - cashRefunds` (cancelled-paid cash orders attributed to `cancelled_shift_id` for cross-shift accuracy). `cardRefunds`, `onlineRefunds`, `creditRecoveriesCard`, and `creditRecoveriesOnline` are reported separately and **never added to or subtracted from `expectedCash`**. Old closed shift rows missing the new credit fields default them to `0`.
- **Reports (`reports.js`):** Cancelled orders (`status <> 'cancelled'`) are excluded from sales/monthly/credit reports. `GET /api/reports/sales`, `/top-items`, `/cashier-sales`, and `/reports/export?type=sales` accept optional `?payment_method=cash|card|online|credit` (and CSV includes `payment_method`). `GET /api/reports/credit` (admin) lists outstanding balances (`balance > 0`, sorted descending, optional `?as_of=YYYY-MM-DD`). `GET /api/reports/export?type=credit_ledger` (admin) exports a UTF-8 BOM CSV of credit orders and customer payments. `GET /api/reports/monthly` and `/purchase-items` support inclusive `from`/`to` (`YYYY-MM-DD`) and `?month=YYYY-MM` with a **366-day max span** (`400` above 366).
