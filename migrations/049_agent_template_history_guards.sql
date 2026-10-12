-- Preserve complete native template revisions and attach durable idempotency
-- metadata to guarded template and history mutations.
ALTER TABLE marketplace_templates ADD COLUMN variables TEXT NOT NULL DEFAULT '[]';
ALTER TABLE version_snapshots ADD COLUMN request_hash TEXT;

CREATE INDEX IF NOT EXISTS idx_document_lifecycle_receipts_resource_created
  ON document_lifecycle_receipts(user_id, resource_id, created_at DESC);
