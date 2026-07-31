CREATE TABLE IF NOT EXISTS token_budget (
  date TEXT NOT NULL,
  tier TEXT NOT NULL,
  used_tokens INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (date, tier)
);
