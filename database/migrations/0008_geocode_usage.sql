-- Hitungan pencarian alamat ke penyedia luar per user per hari (melindungi kuota Geoapify).
CREATE TABLE IF NOT EXISTS geocode_usage (
  user_id TEXT NOT NULL,
  day TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
