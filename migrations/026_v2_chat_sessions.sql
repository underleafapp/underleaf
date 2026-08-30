-- Preserve existing sessions. Earlier migrations already add continuation,
-- turn-index and lessons fields; V2 needs only the new document payloads.
ALTER TABLE chat_sessions ADD COLUMN content TEXT NOT NULL DEFAULT '[]';
ALTER TABLE chat_sessions ADD COLUMN publishing TEXT NOT NULL DEFAULT '{}';
