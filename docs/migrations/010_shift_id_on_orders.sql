-- Stamp orders with the shift they were created under
ALTER TABLE orders ADD COLUMN IF NOT EXISTS shift_id INT REFERENCES shifts(id);
CREATE INDEX IF NOT EXISTS idx_orders_shift_id ON orders (shift_id);
