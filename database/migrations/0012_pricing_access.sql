-- Izin mengubah tarif per admin. Pemilik (email di secret OWNER_EMAIL) selalu boleh dan bisa memberi izin ini.
ALTER TABLE users ADD COLUMN can_manage_pricing INTEGER NOT NULL DEFAULT 0;
