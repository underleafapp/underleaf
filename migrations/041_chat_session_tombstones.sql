-- Prevent a late agent worker from resurrecting a session after the user
-- deletes it. The trigger and the guarded session upsert form one durable
-- deletion boundary without requiring a cross-request in-memory lock.
CREATE TABLE IF NOT EXISTS chat_session_tombstones (
  user_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  deleted_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (user_id, session_id)
);

CREATE TRIGGER IF NOT EXISTS tombstone_deleted_chat_session
AFTER DELETE ON chat_sessions
BEGIN
  INSERT OR IGNORE INTO chat_session_tombstones (user_id, session_id, deleted_at)
  VALUES (OLD.user_id, OLD.id, unixepoch());
END;
