-- The desktop app and its OAuth handoff were removed. Sign-in is web-only,
-- and agents authorize through device authorization instead.

DROP INDEX IF EXISTS idx_desktop_auth_codes_expiry;
DROP TABLE IF EXISTS desktop_auth_codes;
