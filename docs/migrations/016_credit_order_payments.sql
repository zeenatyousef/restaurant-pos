-- 016_credit_order_payments.sql
-- Links optional partial advance payments (paid_now) on Udhar (credit) orders
-- to customer_payments and stores the post-order customer balance snapshot on orders.

ALTER TABLE customer_payments
  ADD COLUMN IF NOT EXISTS order_id INT NULL REFERENCES orders(id);

CREATE INDEX IF NOT EXISTS idx_customer_payments_order_id
  ON customer_payments (order_id)
  WHERE order_id IS NOT NULL;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS customer_balance_after NUMERIC(10,2) NULL;
