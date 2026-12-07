-- Khan Dera Restaurant POS: PostgreSQL schema
-- Run: psql -U postgres -d restaurant_pos -f schema.sql   then   psql ... -f seed_menu.sql
-- Money = PKR, numeric(10,2). Tax/service charge come from `settings` (default 0, update later).

BEGIN;

-- ---------- Users ----------
CREATE TABLE users (
    id            SERIAL PRIMARY KEY,
    name          TEXT        NOT NULL,
    username      TEXT        NOT NULL UNIQUE,
    password_hash TEXT        NOT NULL,
    role          TEXT        NOT NULL CHECK (role IN ('admin', 'cashier')),
    is_active     BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- Menu ----------
CREATE TABLE categories (
    id         SERIAL PRIMARY KEY,
    name       TEXT    NOT NULL UNIQUE,
    sort_order INT     NOT NULL DEFAULT 0
);

CREATE TABLE menu_items (
    id           SERIAL PRIMARY KEY,
    category_id  INT     NOT NULL REFERENCES categories(id),
    name_en      TEXT    NOT NULL,
    name_ur      TEXT,
    name_print   TEXT    NOT NULL,          -- short Roman/English name for thermal slips
    is_available BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order   INT     NOT NULL DEFAULT 0,
    UNIQUE (category_id, name_en)
);

-- One row per size/portion: S/M/L/XL, Full/Half, 1 Litre, Regular ...
CREATE TABLE menu_item_variants (
    id           SERIAL PRIMARY KEY,
    menu_item_id INT          NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    variant_name TEXT         NOT NULL,
    price        NUMERIC(10,2) CHECK (price >= 0),   -- NULL = price not set yet (cannot be ordered)
    is_available BOOLEAN      NOT NULL DEFAULT TRUE,
    UNIQUE (menu_item_id, variant_name)
);

-- Deals / combos / platter: sold as ONE line; contents print on the kitchen ticket
CREATE TABLE deals (
    id           SERIAL PRIMARY KEY,
    name         TEXT          NOT NULL UNIQUE,
    name_ur      TEXT,
    price        NUMERIC(10,2) NOT NULL CHECK (price >= 0),
    is_available BOOLEAN       NOT NULL DEFAULT TRUE,
    sort_order   INT           NOT NULL DEFAULT 0
);

CREATE TABLE deal_items (
    id         SERIAL PRIMARY KEY,
    deal_id    INT  NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
    item_text  TEXT NOT NULL,               -- e.g. '2 Medium Pizza', '1 Litre Drink'
    sort_order INT  NOT NULL DEFAULT 0
);

-- ---------- Orders ----------
-- Daily order number (1, 2, 3 ... restarts every day)
CREATE TABLE order_counters (
    order_date DATE PRIMARY KEY,
    last_no    INT  NOT NULL DEFAULT 0
);

CREATE OR REPLACE FUNCTION next_order_no(d DATE) RETURNS INT AS $$
    INSERT INTO order_counters (order_date, last_no) VALUES (d, 1)
    ON CONFLICT (order_date) DO UPDATE SET last_no = order_counters.last_no + 1
    RETURNING last_no;
$$ LANGUAGE sql;

-- ---------- Shifts (Z-report) ----------
CREATE TABLE shifts (
    id               SERIAL PRIMARY KEY,
    opened_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    closed_at        TIMESTAMPTZ,
    opened_by        INT REFERENCES users(id),
    closed_by        INT REFERENCES users(id),
    opening_cash     NUMERIC(10,2) NOT NULL DEFAULT 0,
    closing_cash     NUMERIC(10,2),
    status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    notes            TEXT,
    sales_total      NUMERIC(10,2) NOT NULL DEFAULT 0,
    cash_sales       NUMERIC(10,2) NOT NULL DEFAULT 0,
    card_sales       NUMERIC(10,2) NOT NULL DEFAULT 0,
    online_sales     NUMERIC(10,2) NOT NULL DEFAULT 0,
    refunds_total    NUMERIC(10,2) NOT NULL DEFAULT 0,
    discounts_total  NUMERIC(10,2) NOT NULL DEFAULT 0,
    orders_count     INT NOT NULL DEFAULT 0,
    cancelled_count  INT NOT NULL DEFAULT 0,
    expected_cash    NUMERIC(10,2) NOT NULL DEFAULT 0,
    variance         NUMERIC(10,2) NOT NULL DEFAULT 0,
    summary          JSONB,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE orders (
    id               SERIAL PRIMARY KEY,
    order_date       DATE          NOT NULL DEFAULT CURRENT_DATE,
    order_no         INT           NOT NULL,                       -- use next_order_no(order_date)
    serial_no        BIGSERIAL     NOT NULL UNIQUE,                -- globally unique, never resets
    order_type       TEXT          NOT NULL CHECK (order_type IN ('dine_in', 'takeaway', 'delivery')),
    table_no         TEXT,
    customer_name    TEXT,
    customer_phone   TEXT,
    delivery_address TEXT,
    status           TEXT          NOT NULL DEFAULT 'placed'
                     CHECK (status IN ('placed', 'completed', 'cancelled')),
    subtotal         NUMERIC(10,2) NOT NULL DEFAULT 0,
    discount         NUMERIC(10,2) NOT NULL DEFAULT 0,
    tax_percent      NUMERIC(5,2)  NOT NULL DEFAULT 0,             -- snapshot from settings
    tax_amount       NUMERIC(10,2) NOT NULL DEFAULT 0,
    service_charge   NUMERIC(10,2) NOT NULL DEFAULT 0,
    delivery_charge  NUMERIC(10,2) NOT NULL DEFAULT 0,
    total            NUMERIC(10,2) NOT NULL DEFAULT 0,
    amount_received  NUMERIC(10,2) CHECK (amount_received >= 0),   -- cash handed over (cash payments)
    payment_method   TEXT          CHECK (payment_method IN ('cash', 'card', 'online')),
    payment_status   TEXT          NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('paid', 'unpaid', 'refunded')),
    notes            TEXT,
    cancellation_reason TEXT,
    shift_id         INT           REFERENCES shifts(id),
    created_by       INT           REFERENCES users(id),
    created_at       TIMESTAMPTZ   NOT NULL DEFAULT now(),
    UNIQUE (order_date, order_no)
);

-- Names and prices are copied (snapshot) so old orders never change when the menu changes
CREATE TABLE order_items (
    id           SERIAL PRIMARY KEY,
    order_id     INT           NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    variant_id   INT           REFERENCES menu_item_variants(id),
    deal_id      INT           REFERENCES deals(id),
    item_name    TEXT          NOT NULL,
    variant_name TEXT,
    qty          INT           NOT NULL CHECK (qty > 0),
    unit_price   NUMERIC(10,2) NOT NULL CHECK (unit_price >= 0),
    line_total   NUMERIC(10,2) GENERATED ALWAYS AS (qty * unit_price) STORED,
    notes        TEXT,                                  -- e.g. 'no onion', pizza flavour for a deal
    CHECK ((variant_id IS NOT NULL AND deal_id IS NULL) OR (variant_id IS NULL AND deal_id IS NOT NULL))
);

-- ---------- Printing ----------
CREATE TABLE print_jobs (
    id         SERIAL PRIMARY KEY,
    order_id   INT         NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    printer    TEXT        NOT NULL CHECK (printer IN ('cashier', 'kitchen')),
    job_type   TEXT        NOT NULL DEFAULT 'order' CHECK (job_type IN ('order', 'cancel')),
    is_reprint BOOLEAN     NOT NULL DEFAULT FALSE,
    job_type   TEXT        NOT NULL DEFAULT 'order'
               CHECK (job_type IN ('order', 'cancel')),
    status     TEXT        NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'printing', 'printed', 'failed', 'cancelled')),
    retries    INT         NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    printed_at TIMESTAMPTZ
);

-- ---------- Purchases and expenses ----------
CREATE TABLE suppliers (
    id    SERIAL PRIMARY KEY,
    name  TEXT NOT NULL,
    phone TEXT,
    notes TEXT
);

CREATE TABLE purchases (
    id            SERIAL PRIMARY KEY,
    supplier_id   INT           REFERENCES suppliers(id),
    purchase_date DATE          NOT NULL DEFAULT CURRENT_DATE,
    total_amount  NUMERIC(10,2) NOT NULL DEFAULT 0,
    paid_amount   NUMERIC(10,2) NOT NULL DEFAULT 0,
    notes         TEXT,
    created_by    INT           REFERENCES users(id),
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE TABLE purchase_items (
    id          SERIAL PRIMARY KEY,
    purchase_id INT            NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
    item_name   TEXT           NOT NULL,
    qty         NUMERIC(12,3)  NOT NULL CHECK (qty > 0),
    unit        TEXT           NOT NULL DEFAULT 'pcs',      -- kg, litre, pcs, dozen ...
    unit_cost   NUMERIC(10,2)  NOT NULL CHECK (unit_cost >= 0),
    line_total  NUMERIC(12,2)  GENERATED ALWAYS AS (qty * unit_cost) STORED
);

CREATE TABLE expenses (
    id           SERIAL PRIMARY KEY,
    title        TEXT          NOT NULL,                    -- bijli, rent, salary ...
    amount       NUMERIC(10,2) NOT NULL CHECK (amount >= 0),
    expense_date DATE          NOT NULL DEFAULT CURRENT_DATE,
    notes        TEXT,
    created_by   INT           REFERENCES users(id),
    created_at   TIMESTAMPTZ   NOT NULL DEFAULT now()
);

-- ---------- Settings and audit ----------
CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE audit_log (
    id         BIGSERIAL PRIMARY KEY,
    user_id    INT         REFERENCES users(id),
    action     TEXT        NOT NULL,                        -- 'order.cancel', 'menu.price_change' ...
    entity     TEXT,
    entity_id  INT,
    details    JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- Indexes ----------
CREATE INDEX idx_orders_date           ON orders (order_date);
CREATE INDEX idx_orders_status         ON orders (status);
CREATE INDEX idx_orders_shift_id       ON orders (shift_id);
CREATE INDEX idx_order_items_order     ON order_items (order_id);
CREATE INDEX idx_print_jobs_status     ON print_jobs (status);
CREATE INDEX idx_purchases_date        ON purchases (purchase_date);
CREATE INDEX idx_expenses_date         ON expenses (expense_date);
CREATE INDEX idx_menu_items_category   ON menu_items (category_id);

-- ---------- Report views (cancelled orders excluded) ----------
CREATE VIEW v_daily_sales AS
SELECT order_date                      AS day,
       COUNT(*)                        AS orders,
       SUM(total)                      AS sales
FROM orders
WHERE status <> 'cancelled'
GROUP BY order_date;

CREATE VIEW v_daily_purchases AS
SELECT purchase_date AS day, SUM(total_amount) AS purchases
FROM purchases
GROUP BY purchase_date;

CREATE VIEW v_item_sales AS
SELECT o.order_date AS day, oi.item_name, oi.variant_name,
       SUM(oi.qty) AS qty, SUM(oi.line_total) AS amount
FROM order_items oi
JOIN orders o ON o.id = oi.order_id
WHERE o.status <> 'cancelled'
GROUP BY o.order_date, oi.item_name, oi.variant_name;

-- Monthly summary: sales vs purchases vs expenses (cancelled orders excluded)
CREATE VIEW v_monthly_summary AS
SELECT mo.month,
       COALESCE(s.orders, 0)    AS orders,
       COALESCE(s.sales, 0)     AS sales,
       COALESCE(p.purchases, 0) AS purchases,
       COALESCE(e.expenses, 0)  AS expenses,
       COALESCE(s.sales, 0) - COALESCE(p.purchases, 0) - COALESCE(e.expenses, 0) AS profit
FROM (
    SELECT date_trunc('month', order_date)::date    AS month FROM orders
    UNION SELECT date_trunc('month', purchase_date)::date FROM purchases
    UNION SELECT date_trunc('month', expense_date)::date  FROM expenses
) mo
LEFT JOIN (SELECT date_trunc('month', order_date)::date AS month, COUNT(*) AS orders, SUM(total) AS sales
           FROM orders WHERE status <> 'cancelled' GROUP BY 1) s ON s.month = mo.month
LEFT JOIN (SELECT date_trunc('month', purchase_date)::date AS month, SUM(total_amount) AS purchases
           FROM purchases GROUP BY 1) p ON p.month = mo.month
LEFT JOIN (SELECT date_trunc('month', expense_date)::date AS month, SUM(amount) AS expenses
           FROM expenses GROUP BY 1) e ON e.month = mo.month;

-- What was bought each month, item by item (Atta, Ghee, Oil ...). 'Atta' and 'atta ' count as the same item.
CREATE VIEW v_monthly_purchase_items AS
SELECT date_trunc('month', p.purchase_date)::date AS month,
       lower(trim(pi.item_name))                  AS item_key,
       MIN(pi.item_name)                          AS item_name,
       pi.unit,
       SUM(pi.qty)                                AS qty,
       SUM(pi.line_total)                         AS amount
FROM purchase_items pi
JOIN purchases p ON p.id = pi.purchase_id
GROUP BY 1, 2, pi.unit;

-- ---------- Default settings (change from the admin panel) ----------
INSERT INTO settings (key, value) VALUES
    ('restaurant_name',     'Khan Dera Restaurant & Fast Food'),
    ('address',             'Main Majhi Sultan Road, Near 482 Adda'),
    ('phone',               '0329-0187845'),
    ('receipt_footer',      'Thank you! Home Delivery: 0329-0187845'),
    ('tax_percent',         '0'),
    ('service_charge_percent', '0'),
    ('delivery_charge',     '0'),
    ('cashier_printer',     'CASHIER_PRINTER_WINDOWS_NAME'),
    ('kitchen_printer_ip',  '192.168.1.50');


CREATE INDEX idx_shifts_closed_at ON shifts (closed_at);

COMMIT;
