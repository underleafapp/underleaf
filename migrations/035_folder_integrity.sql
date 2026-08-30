-- Request-time ancestry checks cannot prevent two concurrent moves from
-- creating a cycle. SQLite serializes these triggers with the write and
-- rejects any parent chain that reaches the row being inserted/updated.
CREATE TRIGGER IF NOT EXISTS prevent_folder_cycle_insert
BEFORE INSERT ON folders
WHEN NEW.parent_id IS NOT NULL
BEGIN
  SELECT CASE WHEN EXISTS (
    WITH RECURSIVE ancestors(id) AS (
      SELECT NEW.parent_id
      UNION
      SELECT f.parent_id FROM folders f
      JOIN ancestors a ON f.id = a.id
      WHERE f.parent_id IS NOT NULL
    )
    SELECT 1 FROM ancestors WHERE id = NEW.id
  ) THEN RAISE(ABORT, 'folder_cycle') END;
END;

CREATE TRIGGER IF NOT EXISTS prevent_folder_cycle_update
BEFORE UPDATE OF parent_id ON folders
WHEN NEW.parent_id IS NOT NULL
BEGIN
  SELECT CASE WHEN EXISTS (
    WITH RECURSIVE ancestors(id) AS (
      SELECT NEW.parent_id
      UNION
      SELECT f.parent_id FROM folders f
      JOIN ancestors a ON f.id = a.id
      WHERE f.parent_id IS NOT NULL
    )
    SELECT 1 FROM ancestors WHERE id = NEW.id
  ) THEN RAISE(ABORT, 'folder_cycle') END;
END;
