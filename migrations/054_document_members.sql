-- People a document's owner has shared it with. An invite is keyed by email
-- so it can be sent before the person has an account; user_id is filled in
-- when they sign in with that (Google-verified) address.
CREATE TABLE IF NOT EXISTS document_members (
  draft_id TEXT NOT NULL,
  email TEXT NOT NULL,
  user_id TEXT,
  role TEXT NOT NULL CHECK (role IN ('editor', 'viewer')),
  invited_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (draft_id, email)
);
CREATE INDEX IF NOT EXISTS idx_document_members_user ON document_members(user_id, draft_id);
CREATE INDEX IF NOT EXISTS idx_document_members_pending_email ON document_members(email) WHERE user_id IS NULL;
