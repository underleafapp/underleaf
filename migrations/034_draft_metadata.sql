-- Server-backed sidebar metadata. NULL means the document is not starred or
-- is not in trash; timestamps retain the ordering/history needed by clients.
ALTER TABLE drafts ADD COLUMN starred_at INTEGER;
ALTER TABLE drafts ADD COLUMN trashed_at INTEGER;

CREATE INDEX IF NOT EXISTS idx_drafts_v2_user_starred
  ON drafts(user_id, starred_at DESC, updated_at DESC, id DESC)
  WHERE document_version = 2 AND starred_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_drafts_v2_user_trashed
  ON drafts(user_id, trashed_at DESC, updated_at DESC, id DESC)
  WHERE document_version = 2 AND trashed_at IS NOT NULL;
