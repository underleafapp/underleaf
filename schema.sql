CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT,
  avatar_url TEXT,
  google_sub TEXT UNIQUE,
  plan TEXT NOT NULL DEFAULT 'free',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  dodo_customer_id TEXT,
  deleted_at INTEGER,
  whitelisted INTEGER,
  invited_by TEXT,
  onboarding_completed_at INTEGER
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  deleted_at INTEGER,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  dodo_subscription_id TEXT UNIQUE,
  dodo_customer_id TEXT,
  provider_product_id TEXT,
  currency TEXT,
  amount_minor INTEGER,
  status TEXT NOT NULL DEFAULT 'active',
  plan TEXT NOT NULL,
  current_period_start INTEGER NOT NULL,
  current_period_end INTEGER NOT NULL,
  paid_through INTEGER,
  grace_ends_at INTEGER,
  last_event_at INTEGER,
  last_event_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  key TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'processed',
  updated_at INTEGER,
  deleted_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_user_lookup
  ON subscriptions(user_id, deleted_at, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_subscriptions_status
  ON subscriptions(status);

CREATE INDEX IF NOT EXISTS idx_users_dodo_customer_id
  ON users(dodo_customer_id)
  WHERE dodo_customer_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_idempotency_keys_status_updated
  ON idempotency_keys(status, updated_at);

CREATE TABLE IF NOT EXISTS token_budget (
  date TEXT NOT NULL,
  tier TEXT NOT NULL,
  used_tokens INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (date, tier)
);

CREATE TABLE IF NOT EXISTS drafts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  folder_id TEXT,
  node_count INTEGER NOT NULL DEFAULT 0,
  document_version INTEGER NOT NULL DEFAULT 2,
  object_key TEXT,
  starred_at INTEGER,
  trashed_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_drafts_user_id ON drafts(user_id);
CREATE INDEX IF NOT EXISTS idx_drafts_user_updated ON drafts(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_drafts_v2_user_updated_cursor
  ON drafts(user_id, updated_at DESC, id DESC) WHERE document_version = 2;
CREATE INDEX IF NOT EXISTS idx_drafts_v2_user_folder_updated_cursor
  ON drafts(user_id, folder_id, updated_at DESC, id DESC) WHERE document_version = 2;
CREATE INDEX IF NOT EXISTS idx_drafts_v2_user_starred
  ON drafts(user_id, starred_at DESC, updated_at DESC, id DESC)
  WHERE document_version = 2 AND starred_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_drafts_v2_user_trashed
  ON drafts(user_id, trashed_at DESC, updated_at DESC, id DESC)
  WHERE document_version = 2 AND trashed_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  parent_id TEXT,
  color TEXT,
  icon TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_folders_user_id ON folders(user_id);
CREATE INDEX IF NOT EXISTS idx_folders_user_parent ON folders(user_id, parent_id);

-- Parent pointers form a tree. Request-time validation is not sufficient when
-- two moves race, so reject cycles at the SQLite boundary as well.
CREATE TRIGGER IF NOT EXISTS prevent_folder_cycle_insert
BEFORE INSERT ON folders
WHEN NEW.parent_id IS NOT NULL
BEGIN
  SELECT CASE WHEN EXISTS (
    WITH RECURSIVE ancestors(id) AS (
      SELECT NEW.parent_id
      UNION
      SELECT f.parent_id FROM folders f
      JOIN ancestors a ON f.id = a.id
      WHERE f.parent_id IS NOT NULL
    )
    SELECT 1 FROM ancestors WHERE id = NEW.id
  ) THEN RAISE(ABORT, 'folder_cycle') END;
END;

CREATE TRIGGER IF NOT EXISTS prevent_folder_cycle_update
BEFORE UPDATE OF parent_id ON folders
WHEN NEW.parent_id IS NOT NULL
BEGIN
  SELECT CASE WHEN EXISTS (
    WITH RECURSIVE ancestors(id) AS (
      SELECT NEW.parent_id
      UNION
      SELECT f.parent_id FROM folders f
      JOIN ancestors a ON f.id = a.id
      WHERE f.parent_id IS NOT NULL
    )
    SELECT 1 FROM ancestors WHERE id = NEW.id
  ) THEN RAISE(ABORT, 'folder_cycle') END;
END;

CREATE TABLE IF NOT EXISTS chat_sessions_v3 (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  draft_id TEXT NOT NULL,
  conversation_title TEXT NOT NULL,
  active_turn_id TEXT,
  provider_context_ref TEXT,
  queue_revision INTEGER NOT NULL DEFAULT 0,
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
  source_queue_id TEXT,
  model_preference TEXT,
  reasoning_effort TEXT,
  user_prompt TEXT,
  attachments TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (user_id, turn_id)
);

CREATE INDEX IF NOT EXISTS idx_chat_turns_v3_session
  ON chat_turns_v3(user_id, session_id, created_at ASC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_turns_v3_one_active_session
  ON chat_turns_v3(user_id, session_id)
  WHERE status IN ('queued', 'running', 'waiting_user', 'waiting_compile', 'waiting_continue');

CREATE INDEX IF NOT EXISTS idx_chat_turns_v3_lease
  ON chat_turns_v3(lease_expires_at);

CREATE INDEX IF NOT EXISTS idx_chat_turns_v3_session_hash
  ON chat_turns_v3(user_id, session_id, input_hash);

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

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT NOT NULL PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_expires ON rate_limits(expires_at);

CREATE TABLE IF NOT EXISTS docx_exports (
  user_id TEXT NOT NULL,
  week TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, week)
);

CREATE TABLE IF NOT EXISTS marketplace_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'custom',
  icon TEXT,
  content TEXT NOT NULL DEFAULT '[]',
  pdf_defaults TEXT,
  style_defaults TEXT,
  preamble TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  featured INTEGER NOT NULL DEFAULT 0,
  usage_count INTEGER NOT NULL DEFAULT 0,
  upvotes INTEGER NOT NULL DEFAULT 0,
  author_id TEXT NOT NULL,
  author_name TEXT NOT NULL DEFAULT '',
  author_avatar TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS marketplace_template_upvotes (
  template_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (template_id, user_id),
  FOREIGN KEY (template_id) REFERENCES marketplace_templates(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS marketplace_template_usage (
  template_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (template_id, user_id),
  FOREIGN KEY (template_id) REFERENCES marketplace_templates(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_marketplace_templates_category ON marketplace_templates(category);
CREATE INDEX IF NOT EXISTS idx_marketplace_templates_featured ON marketplace_templates(featured);
CREATE INDEX IF NOT EXISTS idx_marketplace_templates_upvotes ON marketplace_templates(upvotes DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_templates_created ON marketplace_templates(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_templates_author ON marketplace_templates(author_id);
CREATE INDEX IF NOT EXISTS idx_marketplace_templates_usage ON marketplace_templates(usage_count DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_upvotes_user ON marketplace_template_upvotes(user_id);
CREATE INDEX IF NOT EXISTS idx_marketplace_usage_user ON marketplace_template_usage(user_id);

CREATE TABLE IF NOT EXISTS version_snapshots (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  draft_id TEXT NOT NULL,
  timestamp INTEGER NOT NULL,
  title TEXT NOT NULL,
  node_count INTEGER NOT NULL,
  type TEXT NOT NULL DEFAULT 'auto_save',
  agent_session_id TEXT,
  agent_turn_index INTEGER,
  parent_snapshot_id TEXT,
  label TEXT,
  data TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_version_snapshots_draft ON version_snapshots(user_id, draft_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_version_snapshots_agent ON version_snapshots(agent_session_id) WHERE agent_session_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS draft_save_receipts (
  user_id TEXT NOT NULL,
  draft_id TEXT NOT NULL,
  mutation_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  version INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, draft_id, mutation_id)
);

CREATE INDEX IF NOT EXISTS idx_draft_save_receipts_created_at ON draft_save_receipts(created_at);

CREATE TABLE IF NOT EXISTS uploads (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  draft_id TEXT,
  type TEXT NOT NULL,
  client_key TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_uploads_user_draft ON uploads (user_id, draft_id);

-- Make upload dedupe by (user_id, type, draft_id, client_key) atomic so two
-- concurrent PUTs with the same client key cannot create duplicate rows.
-- SQLite unique indexes treat NULLs as distinct values, so chat images
-- (draft_id IS NULL) need their own partial index.
CREATE UNIQUE INDEX IF NOT EXISTS idx_uploads_dedupe_draft
  ON uploads (user_id, type, draft_id, client_key)
  WHERE draft_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_uploads_dedupe_chat
  ON uploads (user_id, type, client_key)
  WHERE draft_id IS NULL;

CREATE TABLE IF NOT EXISTS desktop_auth_codes (
  code_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_desktop_auth_codes_expiry ON desktop_auth_codes(expires_at);
