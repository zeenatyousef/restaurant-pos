-- Add Udhar (customer credit) tables, 'credit' payment method, and order customer link
CREATE TABLE IF NOT EXISTS customers (
    id           SERIAL PRIMARY KEY,
    name         TEXT          NOT NULL,
    phone        TEXT          NOT NULL,
    credit_limit NUMERIC(10,2) CHECK (credit_limit IS NULL OR credit_limit >= 0),
    is_active    BOOLEAN       NOT NULL DEFAULT TRUE,
    created_at   TIMESTAMPTZ   NOT NULL DEFAULT now(),
    created_by   INT           REFERENCES users(id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_customers_active_phone
  ON customers (phone)
  WHERE is_active = TRUE;

ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_payment_method_check;
ALTER TABLE orders
  ADD CONSTRAINT orders_payment_method_check
  CHECK (payment_method IN ('cash', 'card', 'online', 'credit'));

ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_id INT REFERENCES customers(id);
CREATE INDEX IF NOT EXISTS idx_orders_customer_id ON orders (customer_id);

CREATE TABLE IF NOT EXISTS customer_payments (
    id          SERIAL PRIMARY KEY,
    customer_id INT           NOT NULL REFERENCES customers(id),
    amount      NUMERIC(10,2) NOT NULL CHECK (amount > 0),
    method      TEXT          NOT NULL CHECK (method IN ('cash', 'card', 'online')),
    note        TEXT,
    shift_id    INT           REFERENCES shifts(id),
    created_by  INT           REFERENCES users(id),
    created_at  TIMESTAMPTZ   NOT NULL DEFAULT now(),
    voided_at   TIMESTAMPTZ,
    voided_by   INT           REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_customer_payments_customer_shift
  ON customer_payments (customer_id, shift_id);
CREATE INDEX IF NOT EXISTS idx_customer_payments_shift_id
  ON customer_payments (shift_id);
