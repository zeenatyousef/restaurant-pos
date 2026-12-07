-- Allow 'refunded' payment_status for cancelled paid orders
ALTER TABLE orders
  DROP CONSTRAINT IF EXISTS orders_payment_status_check;
ALTER TABLE orders
  ADD CONSTRAINT orders_payment_status_check
  CHECK (payment_status IN ('paid', 'unpaid', 'refunded'));
