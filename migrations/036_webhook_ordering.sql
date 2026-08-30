-- Persist provider event ordering so delayed webhook deliveries cannot roll a
-- subscription back to an older lifecycle state.
ALTER TABLE subscriptions ADD COLUMN last_event_at INTEGER;
ALTER TABLE subscriptions ADD COLUMN last_event_id TEXT;
