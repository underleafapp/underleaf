ALTER TABLE users ADD COLUMN deleted_at INTEGER;
ALTER TABLE sessions ADD COLUMN deleted_at INTEGER;
ALTER TABLE subscriptions ADD COLUMN deleted_at INTEGER;
ALTER TABLE idempotency_keys ADD COLUMN deleted_at INTEGER;
