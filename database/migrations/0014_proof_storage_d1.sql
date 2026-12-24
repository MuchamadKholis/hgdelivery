-- Allow proof photos to be stored in D1 (chunked) when Google Drive is not configured.
CREATE TABLE order_proofs_new (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  uploaded_by TEXT NOT NULL REFERENCES users(id),
  object_key TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK(size_bytes > 0 AND size_bytes <= 10485760),
  label TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  storage_provider TEXT NOT NULL DEFAULT 'GOOGLE_DRIVE' CHECK(storage_provider IN ('GOOGLE_DRIVE','D1')),
  original_file_name TEXT
);
INSERT INTO order_proofs_new(id,order_id,uploaded_by,object_key,content_type,size_bytes,label,created_at,storage_provider,original_file_name)
  SELECT id,order_id,uploaded_by,object_key,content_type,size_bytes,label,created_at,storage_provider,original_file_name FROM order_proofs;
DROP TABLE order_proofs;
ALTER TABLE order_proofs_new RENAME TO order_proofs;
CREATE INDEX idx_proofs_order ON order_proofs(order_id,created_at DESC);
CREATE INDEX idx_proofs_provider ON order_proofs(storage_provider);
CREATE TABLE proof_chunks (
  proof_id TEXT NOT NULL REFERENCES order_proofs(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY(proof_id,idx)
);
