-- Make upload dedupe by (user_id, type, draft_id, client_key) atomic so two
-- concurrent PUTs with the same client key cannot create duplicate rows.
-- SQLite unique indexes treat NULLs as distinct values, so chat images
-- (draft_id IS NULL) need their own partial index.

CREATE UNIQUE INDEX IF NOT EXISTS idx_uploads_dedupe_draft
  ON uploads (user_id, type, draft_id, client_key)
  WHERE draft_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_uploads_dedupe_chat
  ON uploads (user_id, type, client_key)
  WHERE draft_id IS NULL;
