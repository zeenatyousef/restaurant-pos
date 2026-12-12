# Khan Dera Restaurant POS — Roles & User Accounts

Verified against `backend/src/routes/*.js`, `backend/src/middleware/auth.js`, and `backend/scripts/`.

---

## 1. Role Permissions (`admin` vs `cashier`)

| Capability | Cashier | Admin | API / Code Reference |
| --- | --- | --- | --- |
| View menu & place orders (cash/card/online/unpaid/`credit`) | Yes | Yes | `GET /api/menu`, `POST /api/orders` |
| Mark order `completed` | Yes | Yes | `PATCH /api/orders/:id/status` |
| Cancel an order (`cancelled`) | **No (`403`)** | Yes (`200`) | `orders.js` (`req.user.role !== 'admin'`) |
| Mark an **unpaid** (non-credit) order as `paid` | Yes (`200`) | Yes (`200`) | `PATCH /api/orders/:id/payment` |
| Edit paid order method or switch `paid <-> unpaid` | **No (`403`)** | Yes (`200`) | `PATCH /api/orders/:id/payment` |
| List customers & view customer statement / balance | Yes (`200`) | Yes (`200`) | `GET /api/customers`, `GET /api/customers/:id` |
| Record customer credit recovery payment (`cash`/`card`/`online`) | Yes (`201`) | Yes (`201`) | `POST /api/customers/:id/payments` |
| Create a customer (`name` + `phone`; `credit_limit` is admin-only) | Yes (`201`, no limit) | Yes (`201`) | `POST /api/customers` |
| Edit / deactivate customers & change `credit_limit` | **No (`403`)** | Yes (`200`) | `PATCH /api/customers/:id` |
| Void customer payment (current open shift only) | **No (`403`)** | Yes (`200`) | `POST /api/customers/payments/:paymentId/void` |
| Manual print (`receipt`/`kitchen`), reprint slips & retry failed print jobs | Yes | Yes | `POST /api/orders/:id/print`, `POST /api/orders/:id/reprint`, `POST /api/print-jobs/:id/retry` |
| Open, preview, close, and list register shifts | Yes | Yes | `GET/POST /api/shifts*` |
| Change own password | Yes | Yes | `POST /api/auth/change-password` |
| Manage categories, menu items, variants & deals | **No (`403`)** | Yes | `menu.js` (`POST/PUT/DELETE`) |
| Sold-out toggle (UI & API) | **No (`403`)** | Yes | `/admin` UI + `PATCH /menu-items/:id/availability` (`admin` only) + `PUT /deals/:id` (`admin` only) |
| Suppliers, purchases, expenses (create & delete) | **No (`403`)** | Yes | `purchases.js` |
| Sales, monthly, profit, cashier, credit aging reports & CSV exports | **No (`403`)** | Yes | `reports.js` (`GET /api/reports/credit`, `type=credit_ledger`) |
| Test printers (`cashier` / `kitchen`) | **No (`403`)** | Yes | `POST /api/printers/test` |
| Read public non-sensitive flags & billing rates (`allow_credit`, `tax_percent`, `service_charge_percent`, `delivery_charge`) | Yes (`200`) | Yes (`200`) | `GET /api/settings/public` |
| Restaurant settings (`GET/PUT /api/settings`, toggle `allow_credit`) | **No (`403`)** | Yes | `settings.js` |
| Manage users & reset user passwords | **No (`403`)** | Yes | `users.js` |
| Trigger manual backup & list backups | **No (`403`)** | Yes | `admin.js` |

---

## 2. Creating Accounts

- **CLI (first admin or initial setup on the restaurant PC):**
  ```powershell
  cd backend
  npm run create-user -- "Owner Name" owner <STRONG_PASSWORD> admin
  npm run create-user -- "Cashier Name" cashier1 <STRONG_PASSWORD> cashier
  ```
- **Admin Panel:** Log in at `/admin` -> **Users** -> create additional admin (recommended backup admin) or cashier accounts.
- **Rules:**
  - Every role requires a password of **at least 8 characters**.
  - Usernames are matched **case-insensitively** (`lower(username)`).
  - Public self-signup (`POST /api/auth/signup`) returns **`403`** whenever `ALLOW_SIGNUP=false` (including from `127.0.0.1`), which must stay `false` in production.

---

## 3. Deactivating or Deleting a User

- From **Admin -> Users** (`PUT /api/users/:id` or `DELETE /api/users/:id`):
  - An admin **cannot delete their own account** (`400`).
  - The **last active admin cannot be deleted or deactivated** (`400`).
  - If a user has historical orders, purchases, expenses, or audit log entries, `DELETE /api/users/:id` sets `is_active = FALSE` and increments `token_version` rather than erasing history.
  - Because `requireAuth` checks `is_active` and `token_version` on every API request, disabled users lose access immediately.

---

## 4. Password Resets & Forgotten Admin Password

- **Self-service change:** Any logged-in user can change their own password via **Change Password** (`POST /api/auth/change-password`). Must differ from the old password and be `>= 8` characters; invalidates older tokens immediately and returns a fresh token.
- **Admin reset for staff:** In **Admin -> Users** (`POST /api/users/:id/reset-password`), enter a new password (`>= 8` chars). Old sessions for that user are revoked at once.
- **Forgotten admin password (physical PC access only):**
  1. Open PowerShell or Command Prompt in `backend/` on the restaurant PC.
  2. Run:
     ```powershell
     node scripts/reset-admin-password.js <username> <STRONG_PASSWORD>
     ```
  3. The script hashes the new password (`>= 8` chars), reactivates the account (`is_active = TRUE`), and bumps `token_version` to revoke old sessions. Never expose this script over the network.
