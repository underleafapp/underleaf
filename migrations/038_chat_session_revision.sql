-- Optimistic concurrency for session PATCH and agent persistence.
ALTER TABLE chat_sessions ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
