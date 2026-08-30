CREATE INDEX IF NOT EXISTS idx_drafts_v2_user_updated_cursor
  ON drafts(user_id, updated_at DESC, id DESC) WHERE document_version = 2;
CREATE INDEX IF NOT EXISTS idx_drafts_v2_user_folder_updated_cursor
  ON drafts(user_id, folder_id, updated_at DESC, id DESC) WHERE document_version = 2;
