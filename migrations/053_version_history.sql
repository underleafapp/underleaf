-- Full version history reads the immutable commit log. Record who made each
-- committed version and what it changed. Older rows stay NULL ("unknown").
ALTER TABLE draft_commits ADD COLUMN actor_type TEXT;
ALTER TABLE draft_commits ADD COLUMN actor_name TEXT;
ALTER TABLE draft_commits ADD COLUMN actor_grant_id TEXT;
ALTER TABLE draft_commits ADD COLUMN summary TEXT;
