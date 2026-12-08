-- Hapus akun tanpa merusak riwayat: akun ditandai terhapus (tidak bisa login, hilang dari daftar),
-- nama tetap tercatat di order lama. Email asli disimpan di deleted_email agar email bisa dipakai lagi.
ALTER TABLE users ADD COLUMN deleted_at TEXT;
ALTER TABLE users ADD COLUMN deleted_email TEXT;

-- Rating customer per order (1–5 bintang + komentar), sekali per order setelah order selesai.
CREATE TABLE IF NOT EXISTS order_ratings (
  order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  customer_id TEXT REFERENCES users(id),
  courier_id TEXT REFERENCES users(id),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_order_ratings_courier ON order_ratings(courier_id);
CREATE INDEX IF NOT EXISTS idx_order_ratings_created ON order_ratings(created_at);
