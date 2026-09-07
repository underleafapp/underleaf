-- Migration 044: Server-owned agent queue and steering tables.
-- Persists durable ordered queued submissions and turn steering inputs.

-- 1. Add queue_revision to sessions for optimistic concurrency
ALTER TABLE chat_sessions_v3 ADD COLUMN queue_revision INTEGER NOT NULL DEFAULT 0;

-- 2. Add source_queue_id and turn-start inputs to turns for restartability and traceability
ALTER TABLE chat_turns_v3 ADD COLUMN source_queue_id TEXT;
ALTER TABLE chat_turns_v3 ADD COLUMN model_preference TEXT;
ALTER TABLE chat_turns_v3 ADD COLUMN reasoning_effort TEXT;
ALTER TABLE chat_turns_v3 ADD COLUMN user_prompt TEXT;
ALTER TABLE chat_turns_v3 ADD COLUMN attachments TEXT;

-- 3. Queue submissions table
CREATE TABLE IF NOT EXISTS chat_queued_submissions_v3 (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  client_message_id TEXT NOT NULL,
  message TEXT NOT NULL,
  attachments TEXT NOT NULL DEFAULT '[]',
  model_preference TEXT,
  reasoning_effort TEXT,
  position INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'promoted', 'removed')),
  promoted_turn_id TEXT,
  input_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_chat_queued_submissions_v3_session_pos
  ON chat_queued_submissions_v3(user_id, session_id, position ASC);

CREATE INDEX IF NOT EXISTS idx_chat_queued_submissions_v3_session_status
  ON chat_queued_submissions_v3(user_id, session_id, status);

CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_queued_submissions_v3_client_msg
  ON chat_queued_submissions_v3(user_id, session_id, client_message_id);

CREATE INDEX IF NOT EXISTS idx_chat_queued_submissions_v3_input_hash
  ON chat_queued_submissions_v3(user_id, session_id, input_hash);

-- 4. Turn steers table
CREATE TABLE IF NOT EXISTS chat_turn_steers_v3 (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  target_turn_id TEXT NOT NULL,
  client_message_id TEXT NOT NULL,
  input TEXT NOT NULL,
  attachments TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL CHECK (status IN ('accepted', 'claimed', 'applied', 'failed', 'withdrawn')),
  error TEXT,
  input_hash TEXT NOT NULL,
  claimed_at INTEGER,
  applied_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_chat_turn_steers_v3_turn
  ON chat_turn_steers_v3(user_id, session_id, target_turn_id, status, created_at ASC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_turn_steers_v3_client_msg
  ON chat_turn_steers_v3(user_id, session_id, client_message_id);

CREATE INDEX IF NOT EXISTS idx_chat_turn_steers_v3_input_hash
  ON chat_turn_steers_v3(user_id, target_turn_id, input_hash);
