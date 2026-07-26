ALTER TABLE users ADD COLUMN whitelisted INTEGER;
ALTER TABLE users ADD COLUMN invited_by TEXT;
UPDATE users SET whitelisted = 1 WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS waitlist (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  position INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting',
  referral_code TEXT NOT NULL UNIQUE,
  referred_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS invite_codes (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  owner_user_id TEXT NOT NULL,
  used_by_user_id TEXT,
  used_by_email TEXT,
  used_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_waitlist_email ON waitlist(email);
CREATE INDEX IF NOT EXISTS idx_waitlist_referral_code ON waitlist(referral_code);
CREATE INDEX IF NOT EXISTS idx_invite_codes_owner ON invite_codes(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_invite_codes_code ON invite_codes(code);
