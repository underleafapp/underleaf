CREATE TABLE IF NOT EXISTS docx_exports (
  user_id TEXT NOT NULL,
  week TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, week)
);
