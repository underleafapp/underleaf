-- Permanent identities and transactionally recorded immutable commits.
CREATE TABLE IF NOT EXISTS draft_tombstones (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  deleted_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS draft_commits (
  object_key TEXT PRIMARY KEY,
  draft_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  committed_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_draft_commits_latest
  ON draft_commits(user_id, draft_id, version DESC);
-- Existing indexed pointers are acknowledged commits too.
INSERT OR IGNORE INTO draft_commits (object_key, draft_id, user_id, version, committed_at)
SELECT COALESCE(object_key, 'drafts/' || user_id || '/' || id || '/draft.json'), id, user_id, version, updated_at FROM drafts
WHERE document_version = 2;
-- History used seconds before this migration; preserve order in milliseconds.
UPDATE version_snapshots SET timestamp = timestamp * 1000, created_at = created_at * 1000
WHERE timestamp < 100000000000;
