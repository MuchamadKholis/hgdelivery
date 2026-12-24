-- Jenis layanan HG Express: REGULAR, SAMEDAY (maks 24 jam), INSTANT (maks 6 jam).
-- Kolom lama delivery_speed dibatasi SAME_DAY/KILAT, jadi disimpan di kolom baru tanpa mengubah tabel.
ALTER TABLE orders ADD COLUMN service_level TEXT;
UPDATE orders SET service_level = CASE delivery_speed WHEN 'KILAT' THEN 'INSTANT' WHEN 'SAME_DAY' THEN 'SAMEDAY' END WHERE type='SEND' AND service_level IS NULL;
