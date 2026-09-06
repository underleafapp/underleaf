-- Durable agent turn lifecycle. This migration is additive so existing V2
-- sessions remain readable while clients roll onto protocol v2.
ALTER TABLE chat_sessions ADD COLUMN conversation_title TEXT;
ALTER TABLE chat_sessions ADD COLUMN active_turn_id TEXT;
ALTER TABLE chat_sessions ADD COLUMN active_turn_status TEXT;
ALTER TABLE chat_sessions ADD COLUMN active_turn_error_code TEXT;
ALTER TABLE chat_sessions ADD COLUMN active_turn_error_message TEXT;
ALTER TABLE chat_sessions ADD COLUMN active_turn_updated_at INTEGER;
ALTER TABLE chat_sessions ADD COLUMN compilation_fix_count INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS chat_agent_turns (
  user_id TEXT NOT NULL,
  turn_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  draft_id TEXT,
  status TEXT NOT NULL CHECK (status IN (
    'queued', 'running', 'waiting_user', 'waiting_compile',
    'waiting_continue', 'completed', 'failed', 'cancelled'
  )),
  request_hash TEXT NOT NULL,
  base_document_digest TEXT,
  latest_document_digest TEXT,
  document_revision INTEGER,
  document_cloud_version INTEGER,
  lease_id TEXT,
  lease_expires_at INTEGER,
  cancel_requested INTEGER NOT NULL DEFAULT 0,
  cancel_requested_at INTEGER,
  question_id TEXT,
  resume_token TEXT,
  compile_attempts INTEGER NOT NULL DEFAULT 0,
  last_event_id INTEGER NOT NULL DEFAULT 0,
  terminal_message_id TEXT,
  error_code TEXT,
  error_message TEXT,
  payload TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (user_id, turn_id)
);

CREATE INDEX IF NOT EXISTS idx_chat_agent_turns_session
  ON chat_agent_turns(user_id, session_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_agent_turns_active
  ON chat_agent_turns(user_id, session_id, status, updated_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_agent_turns_one_active_session
  ON chat_agent_turns(user_id, session_id)
  WHERE status IN ('queued', 'running', 'waiting_user', 'waiting_compile', 'waiting_continue');
CREATE INDEX IF NOT EXISTS idx_chat_agent_turns_lease
  ON chat_agent_turns(lease_expires_at);
CREATE INDEX IF NOT EXISTS idx_chat_agent_turns_session_request
  ON chat_agent_turns(user_id, session_id, request_hash);
