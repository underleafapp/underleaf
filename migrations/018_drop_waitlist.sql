-- Open access: the waitlist gate is removed entirely.
-- All users get in immediately on sign-in, so the waitlist and invite_codes
-- tables are no longer needed. The users.whitelisted / users.invited_by
-- columns stay behind (SQLite column drops require a table rebuild).

UPDATE users SET whitelisted = 1 WHERE whitelisted IS NOT 1 AND deleted_at IS NULL;

DROP TABLE IF EXISTS waitlist;
DROP TABLE IF EXISTS invite_codes;
