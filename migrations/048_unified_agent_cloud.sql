-- Revocable CLI/MCP credentials and a durable per-user document change feed.
CREATE TABLE IF NOT EXISTS agent_device_authorizations (
  device_code_hash TEXT PRIMARY KEY,
  user_code TEXT NOT NULL UNIQUE,
  client_name TEXT NOT NULL,
  requested_scopes_json TEXT NOT NULL,
  granted_scopes_json TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'denied', 'exchanged')),
  user_id TEXT,
  grant_id TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  approved_at INTEGER,
  token_issued_at INTEGER,
  last_polled_at INTEGER,
  poll_interval INTEGER NOT NULL DEFAULT 5
);

CREATE INDEX IF NOT EXISTS idx_agent_device_authorizations_expiry
  ON agent_device_authorizations(expires_at);

CREATE TABLE IF NOT EXISTS agent_grants (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  scopes_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER,
  revoked_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_agent_grants_user
  ON agent_grants(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS agent_access_tokens (
  token_hash TEXT PRIMARY KEY,
  grant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_used_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_agent_access_tokens_grant
  ON agent_access_tokens(grant_id, expires_at);

CREATE TABLE IF NOT EXISTS agent_refresh_tokens (
  token_hash TEXT PRIMARY KEY,
  grant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  family_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER,
  replacement_token_hash TEXT
);

CREATE INDEX IF NOT EXISTS idx_agent_refresh_tokens_grant
  ON agent_refresh_tokens(grant_id, expires_at);

-- Only hashes are persisted. The response tokens for one request are derived
-- deterministically from the presented refresh token, request id, and a
-- deployment secret so retrying a lost response returns the same credentials.
CREATE TABLE IF NOT EXISTS agent_refresh_rotations (
  consumed_token_hash TEXT NOT NULL,
  request_id TEXT NOT NULL,
  access_token_hash TEXT NOT NULL,
  refresh_token_hash TEXT NOT NULL,
  access_expires_at INTEGER NOT NULL,
  refresh_expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (consumed_token_hash, request_id)
);

CREATE TABLE IF NOT EXISTS personal_templates (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  data_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_personal_templates_user_updated
  ON personal_templates(user_id, updated_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS personal_template_migrations (
  user_id TEXT PRIMARY KEY,
  migration_token TEXT NOT NULL,
  migrated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS document_lifecycle_receipts (
  user_id TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, resource_id, operation_id)
);

CREATE INDEX IF NOT EXISTS idx_document_lifecycle_receipts_created_at
  ON document_lifecycle_receipts(created_at);

CREATE TABLE IF NOT EXISTS draft_change_events (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('user', 'agent')),
  actor_user_id TEXT NOT NULL,
  actor_grant_id TEXT,
  actor_name TEXT,
  draft_id TEXT,
  server_version INTEGER,
  payload_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_draft_change_events_user_sequence
  ON draft_change_events(user_id, sequence);

CREATE INDEX IF NOT EXISTS idx_draft_change_events_retention
  ON draft_change_events(occurred_at);

CREATE TABLE IF NOT EXISTS document_operation_receipts (
  user_id TEXT NOT NULL,
  draft_id TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, draft_id, operation_id)
);

CREATE INDEX IF NOT EXISTS idx_document_operation_receipts_created_at
  ON document_operation_receipts(created_at);
