ALTER TABLE docx_exports ADD COLUMN last_operation_id TEXT;

CREATE TABLE IF NOT EXISTS docx_export_reservations (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  operation_id TEXT NOT NULL,
  request_hash TEXT NOT NULL CHECK (length(request_hash) = 64 AND request_hash NOT GLOB '*[^0-9a-f]*'),
  week TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('pending', 'allowed', 'denied')),
  remaining INTEGER NOT NULL DEFAULT 0 CHECK (remaining >= 0),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, operation_id)
);

CREATE INDEX IF NOT EXISTS idx_docx_export_reservations_created_at
  ON docx_export_reservations(created_at);
