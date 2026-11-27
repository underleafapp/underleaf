-- Post-deploy maintenance script: Cleanup legacy agent chat tables and triggers.
-- Run this migration manually after the V3 Functions bundle has been deployed
-- and verified in production.

DROP TRIGGER IF EXISTS tombstone_deleted_chat_session;
DROP TABLE IF EXISTS chat_session_tombstones;
DROP TABLE IF EXISTS chat_session_write_locks;
DROP TABLE IF EXISTS chat_agent_turns;
DROP TABLE IF EXISTS chat_sessions;
