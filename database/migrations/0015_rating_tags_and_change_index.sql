-- Tag cepat pada rating (pujian/keluhan), dan indeks untuk cek perubahan order tiap menit.
ALTER TABLE order_ratings ADD COLUMN tags TEXT;
CREATE INDEX IF NOT EXISTS idx_orders_updated ON orders(updated_at);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
CREATE INDEX IF NOT EXISTS idx_orders_courier_updated ON orders(courier_id,updated_at);
CREATE INDEX IF NOT EXISTS idx_orders_courier_assigned ON orders(courier_id,assigned_at);
CREATE INDEX IF NOT EXISTS idx_orders_customer_updated ON orders(customer_id,updated_at);
