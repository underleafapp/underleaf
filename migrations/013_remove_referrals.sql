CREATE TABLE waitlist_new (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  position INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

INSERT INTO waitlist_new (id, email, position, status, created_at, updated_at)
  SELECT id, email, position, status, created_at, updated_at FROM waitlist;

DROP TABLE waitlist;
ALTER TABLE waitlist_new RENAME TO waitlist;

CREATE INDEX IF NOT EXISTS idx_waitlist_email ON waitlist(email);
