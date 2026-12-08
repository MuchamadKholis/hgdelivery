-- Jenis kendaraan kurir (BIKE / CAR), kurir tersedia per tanggal, dan kurir pilihan customer.
ALTER TABLE users ADD COLUMN courier_vehicle TEXT CHECK(courier_vehicle IS NULL OR courier_vehicle IN ('BIKE','CAR'));
ALTER TABLE orders ADD COLUMN preferred_courier_id TEXT REFERENCES users(id);
CREATE TABLE IF NOT EXISTS courier_availability (
  day TEXT NOT NULL,
  courier_id TEXT NOT NULL REFERENCES users(id),
  set_by TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (day, courier_id)
);
CREATE INDEX IF NOT EXISTS idx_courier_availability_day ON courier_availability(day);
