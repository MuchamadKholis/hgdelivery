-- Admin yang ditandai sebagai CP (contact person) muncul sebagai tujuan "Admin" di tombol Kirim WhatsApp.
ALTER TABLE users ADD COLUMN is_cp INTEGER NOT NULL DEFAULT 0;
