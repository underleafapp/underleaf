-- Per-account onboarding tour completion, synced across devices.
-- NULL = tour not completed for this account.
ALTER TABLE users ADD COLUMN onboarding_completed_at INTEGER;
