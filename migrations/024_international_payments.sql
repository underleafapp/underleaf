ALTER TABLE subscriptions ADD COLUMN provider_product_id TEXT;
ALTER TABLE subscriptions ADD COLUMN currency TEXT;
ALTER TABLE subscriptions ADD COLUMN amount_minor INTEGER;
ALTER TABLE subscriptions ADD COLUMN paid_through INTEGER;
ALTER TABLE subscriptions ADD COLUMN grace_ends_at INTEGER;

ALTER TABLE idempotency_keys ADD COLUMN status TEXT NOT NULL DEFAULT 'processed';
ALTER TABLE idempotency_keys ADD COLUMN updated_at INTEGER;
