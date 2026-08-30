-- The original snapshot migration used the legacy block_count name while the
-- V2 API and canonical schema use node_count. Rename in place so existing
-- history stays readable and new deployments cannot drift from schema.sql.
ALTER TABLE version_snapshots RENAME COLUMN block_count TO node_count;

-- A mutation receipt makes retrying an interrupted PATCH/PUT safe. The
-- request hash prevents an accidental reuse of a UUID from overwriting a
-- different document state.
CREATE TABLE IF NOT EXISTS draft_save_receipts (
  user_id TEXT NOT NULL,
  draft_id TEXT NOT NULL,
  mutation_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  version INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, draft_id, mutation_id)
);

CREATE INDEX IF NOT EXISTS idx_draft_save_receipts_created_at
  ON draft_save_receipts(created_at);
