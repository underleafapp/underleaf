CREATE TABLE IF NOT EXISTS version_snapshots (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  draft_id TEXT NOT NULL,
  timestamp INTEGER NOT NULL,
  title TEXT NOT NULL,
  block_count INTEGER NOT NULL,
  type TEXT NOT NULL DEFAULT 'auto_save',
  agent_session_id TEXT,
  agent_turn_index INTEGER,
  parent_snapshot_id TEXT,
  label TEXT,
  data TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_version_snapshots_draft ON version_snapshots(user_id, draft_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_version_snapshots_agent ON version_snapshots(agent_session_id) WHERE agent_session_id IS NOT NULL;
