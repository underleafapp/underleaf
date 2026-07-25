CREATE TABLE IF NOT EXISTS chat_sessions (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  draft_id TEXT,
  title TEXT NOT NULL DEFAULT 'New Chat',
  messages TEXT NOT NULL DEFAULT '[]',
  blocks TEXT NOT NULL DEFAULT '[]',
  pdf_options TEXT NOT NULL DEFAULT '{}',
  block_defaults TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_chat_sessions_user_id ON chat_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_chat_sessions_draft_id ON chat_sessions(draft_id);
CREATE INDEX IF NOT EXISTS idx_chat_sessions_updated ON chat_sessions(user_id, updated_at DESC);
