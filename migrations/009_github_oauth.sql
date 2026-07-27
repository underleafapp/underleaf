ALTER TABLE users ADD COLUMN github_sub TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_github_sub ON users(github_sub);
