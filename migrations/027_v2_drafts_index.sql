ALTER TABLE drafts ADD COLUMN document_version INTEGER NOT NULL DEFAULT 1;
CREATE INDEX IF NOT EXISTS idx_drafts_user_document_version ON drafts(user_id, document_version, updated_at DESC);
