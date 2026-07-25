CREATE TABLE IF NOT EXISTS draft_shares (
  id TEXT PRIMARY KEY,
  draft_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  shared_with_user_id TEXT,
  permission TEXT NOT NULL DEFAULT 'view' CHECK(permission IN ('view', 'comment', 'edit')),
  token TEXT UNIQUE,
  expires_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (draft_id) REFERENCES drafts(id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id) REFERENCES users(id),
  FOREIGN KEY (shared_with_user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_shares_draft ON draft_shares(draft_id);
CREATE INDEX IF NOT EXISTS idx_shares_user ON draft_shares(shared_with_user_id);
CREATE INDEX IF NOT EXISTS idx_shares_token ON draft_shares(token);
CREATE INDEX IF NOT EXISTS idx_shares_owner ON draft_shares(owner_id);

CREATE TABLE IF NOT EXISTS draft_comments (
  id TEXT PRIMARY KEY,
  draft_id TEXT NOT NULL,
  block_id TEXT,
  parent_id TEXT,
  author_id TEXT NOT NULL,
  content TEXT NOT NULL,
  resolved_at INTEGER,
  resolved_by TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (draft_id) REFERENCES drafts(id) ON DELETE CASCADE,
  FOREIGN KEY (parent_id) REFERENCES draft_comments(id) ON DELETE CASCADE,
  FOREIGN KEY (author_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_comments_draft ON draft_comments(draft_id);
CREATE INDEX IF NOT EXISTS idx_comments_block ON draft_comments(block_id);
CREATE INDEX IF NOT EXISTS idx_comments_author ON draft_comments(author_id);
CREATE INDEX IF NOT EXISTS idx_comments_parent ON draft_comments(parent_id);
