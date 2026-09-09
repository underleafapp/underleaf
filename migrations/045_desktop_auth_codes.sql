-- One-time PKCE authorization codes for the native desktop OAuth handoff.
CREATE TABLE IF NOT EXISTS desktop_auth_codes (
  code_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_desktop_auth_codes_expiry ON desktop_auth_codes(expires_at);
