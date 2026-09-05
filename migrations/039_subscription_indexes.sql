CREATE INDEX IF NOT EXISTS idx_subscriptions_user_lookup
  ON subscriptions(user_id, deleted_at, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_subscriptions_status
  ON subscriptions(status);

CREATE INDEX IF NOT EXISTS idx_users_dodo_customer_id
  ON users(dodo_customer_id)
  WHERE dodo_customer_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_idempotency_keys_status_updated
  ON idempotency_keys(status, updated_at);
