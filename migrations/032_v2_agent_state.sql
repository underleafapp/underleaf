-- V2 agent sessions retain the same canonical document metadata as drafts.
-- Nullable columns keep existing chat sessions readable without backfilling
-- potentially large JSON payloads during deploy.
ALTER TABLE chat_sessions ADD COLUMN variables TEXT NOT NULL DEFAULT '[]';
ALTER TABLE chat_sessions ADD COLUMN document_revision INTEGER;
ALTER TABLE chat_sessions ADD COLUMN document_cloud_version INTEGER;
ALTER TABLE chat_sessions ADD COLUMN document_digest TEXT;
