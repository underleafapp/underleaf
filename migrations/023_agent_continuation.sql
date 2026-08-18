ALTER TABLE chat_sessions ADD COLUMN agent_continuation_token TEXT;
ALTER TABLE chat_sessions ADD COLUMN agent_continuation_reason TEXT;
ALTER TABLE chat_sessions ADD COLUMN agent_continuation_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE chat_sessions ADD COLUMN agent_continuation_expires_at INTEGER;
ALTER TABLE chat_sessions ADD COLUMN agent_continuation_claim_id TEXT;
ALTER TABLE chat_sessions ADD COLUMN agent_continuation_claimed_until INTEGER;
