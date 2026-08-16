CREATE TABLE IF NOT EXISTS marketplace_template_usage (
  template_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (template_id, user_id),
  FOREIGN KEY (template_id) REFERENCES marketplace_templates(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_marketplace_usage_user ON marketplace_template_usage(user_id);
CREATE INDEX IF NOT EXISTS idx_marketplace_templates_usage ON marketplace_templates(usage_count DESC);

-- Repair upvote counters that may have drifted from non-transactional updates.
UPDATE marketplace_templates
SET upvotes = (
  SELECT COUNT(*) FROM marketplace_template_upvotes u WHERE u.template_id = marketplace_templates.id
);
