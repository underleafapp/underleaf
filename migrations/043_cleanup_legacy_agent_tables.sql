-- Migration 043: Legacy agent chat cleanup placeholder.
-- Drops of legacy chat_sessions, chat_agent_turns, chat_session_write_locks,
-- and chat_session_tombstones are deferred to post-deploy maintenance to prevent
-- breaking the live deployment during the CI deployment window.

SELECT 1;
