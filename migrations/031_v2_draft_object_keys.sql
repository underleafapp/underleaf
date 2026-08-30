-- Immutable R2 document versions. `object_key` is the committed pointer;
-- legacy V2 records without one continue to read their draft.json object.
ALTER TABLE drafts ADD COLUMN object_key TEXT;
CREATE INDEX IF NOT EXISTS idx_drafts_v2_object_key ON drafts(object_key) WHERE document_version = 2;
