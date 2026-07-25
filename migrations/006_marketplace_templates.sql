CREATE TABLE IF NOT EXISTS marketplace_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'custom',
  icon TEXT,
  initial_blocks TEXT NOT NULL DEFAULT '[]',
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

CREATE INDEX IF NOT EXISTS idx_marketplace_templates_category ON marketplace_templates(category);
CREATE INDEX IF NOT EXISTS idx_marketplace_templates_featured ON marketplace_templates(featured);
CREATE INDEX IF NOT EXISTS idx_marketplace_templates_upvotes ON marketplace_templates(upvotes DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_templates_created ON marketplace_templates(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_templates_author ON marketplace_templates(author_id);
CREATE INDEX IF NOT EXISTS idx_marketplace_upvotes_user ON marketplace_template_upvotes(user_id);
