-- Only a row pointing at a published KV revision is live. Leave earlier
-- metadata alone, including rows created during the Worker rollout.
ALTER TABLE shares ADD COLUMN copy_key TEXT;
CREATE VIEW published_shares AS
SELECT * FROM shares WHERE deleted_at IS NULL AND copy_key IS NOT NULL;

-- A new upload starts here with a grace period in case the Worker stops
-- before publishing it. Switching the live key and retiring the old one
-- happen in the same transaction. Failed KV deletes can be retried later.
CREATE TABLE share_cleanup (
  copy_key TEXT PRIMARY KEY,
  delete_after INTEGER NOT NULL
);
CREATE INDEX idx_share_cleanup_due ON share_cleanup(delete_after);

CREATE TRIGGER share_created AFTER INSERT ON shares WHEN NEW.copy_key IS NOT NULL
BEGIN
  DELETE FROM share_cleanup WHERE copy_key = NEW.copy_key;
END;

CREATE TRIGGER share_replaced AFTER UPDATE OF copy_key ON shares
BEGIN
  DELETE FROM share_cleanup WHERE copy_key = NEW.copy_key;
  INSERT INTO share_cleanup (copy_key, delete_after) VALUES (OLD.copy_key, 0);
END;

CREATE TRIGGER share_removed AFTER DELETE ON shares WHEN OLD.copy_key IS NOT NULL
BEGIN
  INSERT INTO share_cleanup (copy_key, delete_after) VALUES (OLD.copy_key, 0);
END;
