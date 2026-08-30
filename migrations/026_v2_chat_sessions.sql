-- V2-only agent sessions. Existing block-backed sessions are intentionally
-- discarded; there is no compatible migration from the old model.
DROP TABLE IF EXISTS chat_sessions;

CREATE TABLE chat_sessions (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  draft_id TEXT,
  title TEXT NOT NULL DEFAULT 'New Chat',
  messages TEXT NOT NULL DEFAULT '[]',
  content TEXT NOT NULL DEFAULT '[]',
  publishing TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  turn_index INTEGER NOT NULL DEFAULT 0,
  lessons TEXT,
  agent_continuation_token TEXT,
  agent_continuation_reason TEXT,
  agent_continuation_count INTEGER NOT NULL DEFAULT 0,
  agent_continuation_expires_at INTEGER,
  agent_continuation_claim_id TEXT,
  agent_continuation_claimed_until INTEGER,
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_chat_sessions_user_id ON chat_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_chat_sessions_draft_id ON chat_sessions(draft_id);
CREATE INDEX IF NOT EXISTS idx_chat_sessions_updated ON chat_sessions(user_id, updated_at DESC);
