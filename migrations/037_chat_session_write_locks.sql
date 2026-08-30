-- Durable per-session lease preventing two agent workers from loading and
-- overwriting the same conversation concurrently. Expired leases are safely
-- taken over by the next request.
CREATE TABLE IF NOT EXISTS chat_session_write_locks (
  user_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  claim_id TEXT NOT NULL,
  claimed_until INTEGER NOT NULL,
  PRIMARY KEY (user_id, session_id)
);
