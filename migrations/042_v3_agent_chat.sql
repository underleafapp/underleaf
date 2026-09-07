-- Migration 042: V3 isolated agent chat tables.
-- Persists session identity, durable turn states, and visible messages
-- without storing full document objects in D1 (staged document snapshots live in R2).

CREATE TABLE IF NOT EXISTS chat_sessions_v3 (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  draft_id TEXT NOT NULL,
  conversation_title TEXT NOT NULL,
  active_turn_id TEXT,
  provider_context_ref TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_chat_sessions_v3_user_draft
  ON chat_sessions_v3(user_id, draft_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_sessions_v3_user_updated
  ON chat_sessions_v3(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS chat_turns_v3 (
  user_id TEXT NOT NULL,
  turn_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  draft_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN (
    'queued', 'running', 'waiting_user', 'waiting_compile',
    'waiting_continue', 'completed', 'failed', 'cancelled'
  )),
  input_hash TEXT NOT NULL,
  base_draft_version INTEGER NOT NULL,
  base_draft_digest TEXT NOT NULL,
  r2_checkpoint_key TEXT,
  checkpoint_version INTEGER,
  checkpoint_digest TEXT,
  lease_id TEXT,
  lease_expires_at INTEGER,
  resume_token TEXT,
  resume_kind TEXT CHECK (resume_kind IS NULL OR resume_kind IN ('answer', 'compile_result', 'continue')),
  resume_payload TEXT,
  last_event_id INTEGER NOT NULL DEFAULT 0,
  cancel_requested INTEGER NOT NULL DEFAULT 0,
  cancel_requested_at INTEGER,
  error_code TEXT,
  error_message TEXT,
  acknowledged_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (user_id, turn_id)
);

CREATE INDEX IF NOT EXISTS idx_chat_turns_v3_session
  ON chat_turns_v3(user_id, session_id, created_at ASC);

-- Enforce exactly one active (nonterminal) turn per session
CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_turns_v3_one_active_session
  ON chat_turns_v3(user_id, session_id)
  WHERE status IN ('queued', 'running', 'waiting_user', 'waiting_compile', 'waiting_continue');

CREATE INDEX IF NOT EXISTS idx_chat_turns_v3_lease
  ON chat_turns_v3(lease_expires_at);

CREATE INDEX IF NOT EXISTS idx_chat_turns_v3_session_hash
  ON chat_turns_v3(user_id, session_id, input_hash);

CREATE TABLE IF NOT EXISTS chat_messages_v3 (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  turn_id TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  display_kind TEXT NOT NULL DEFAULT 'text' CHECK (display_kind IN ('text', 'activity', 'question', 'warning', 'error')),
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_v3_session_seq
  ON chat_messages_v3(user_id, session_id, sequence ASC);

CREATE INDEX IF NOT EXISTS idx_chat_messages_v3_turn
  ON chat_messages_v3(user_id, turn_id);
