-- The V1 draft index carried block/editor/template fields that are not part of
-- the V2 repository. Keep only metadata needed to list and locate V2 documents.
CREATE TABLE drafts_v2 (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  folder_id TEXT,
  node_count INTEGER NOT NULL DEFAULT 0,
  document_version INTEGER NOT NULL DEFAULT 2
);

INSERT INTO drafts_v2 (id, user_id, title, updated_at, created_at, version, folder_id, node_count, document_version)
SELECT id, user_id, title, updated_at, created_at, version, folder_id, COALESCE(block_count, 0), 2
FROM drafts
WHERE document_version = 2;

DROP TABLE drafts;
ALTER TABLE drafts_v2 RENAME TO drafts;

CREATE INDEX IF NOT EXISTS idx_drafts_user_id ON drafts(user_id);
CREATE INDEX IF NOT EXISTS idx_drafts_user_updated ON drafts(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_drafts_user_document_version ON drafts(user_id, document_version, updated_at DESC);
