-- Reserve deterministic identities for cloud lifecycle operations that create
-- a new document. The claim makes concurrent retries share one immutable R2
-- object key and one stable creation timestamp before their pointer commit.
CREATE TABLE IF NOT EXISTS document_lifecycle_claims (
  user_id TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  target_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, resource_id, operation_id)
);

CREATE INDEX IF NOT EXISTS idx_document_lifecycle_claims_created_at
  ON document_lifecycle_claims(created_at);
