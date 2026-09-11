-- 046_remove_folders.sql: Remove folder support entirely

-- Drop triggers preventing folder cycles
DROP TRIGGER IF EXISTS prevent_folder_cycle_insert;
DROP TRIGGER IF EXISTS prevent_folder_cycle_update;

-- Drop folder-related indexes
DROP INDEX IF EXISTS idx_drafts_v2_user_folder_updated_cursor;
DROP INDEX IF EXISTS idx_drafts_user_folder;
DROP INDEX IF EXISTS idx_folders_user_id;
DROP INDEX IF EXISTS idx_folders_user_parent;

-- Drop folders table
DROP TABLE IF EXISTS folders;

-- Drop folder_id column from drafts table
ALTER TABLE drafts DROP COLUMN folder_id;
