// @vitest-environment node
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

describe("durable agent v3 migrations", () => {
  it("keeps v3 tables deployable and cleans up legacy tables", () => {
    const root = process.cwd()
    const schema = readFileSync(join(root, "schema.sql"), "utf8")
    const workflow = readFileSync(join(root, ".github/workflows/web.yml"), "utf8")

    expect(schema).toContain("CREATE TABLE IF NOT EXISTS chat_sessions_v3")
    expect(schema).toContain("CREATE TABLE IF NOT EXISTS chat_turns_v3")
    expect(schema).toContain("CREATE TABLE IF NOT EXISTS chat_messages_v3")
    expect(schema).toContain("CREATE TABLE IF NOT EXISTS chat_queued_submissions_v3")
    expect(schema).toContain("CREATE TABLE IF NOT EXISTS chat_turn_steers_v3")
    expect(schema).toContain("queue_revision")
    expect(schema).toContain("source_queue_id")
    expect(schema).toContain("idx_chat_turns_v3_one_active_session")
    expect(schema).not.toContain("CREATE TABLE IF NOT EXISTS chat_agent_turns")
    expect(schema).not.toContain("CREATE TABLE IF NOT EXISTS chat_session_tombstones")

    expect(workflow).toContain("wrangler d1 migrations apply underleaf --remote")
    expect(workflow.indexOf("wrangler d1 migrations apply underleaf --remote")).toBeLessThan(workflow.indexOf("pages deploy dist/"))

    const verify = `
      import { readFileSync } from "node:fs";
      import { Database } from "bun:sqlite";
      const db = new Database(":memory:");
      // Pre-existing schema before v3
      db.exec(\`CREATE TABLE chat_sessions (
        id TEXT NOT NULL, user_id TEXT NOT NULL, draft_id TEXT, title TEXT,
        messages TEXT, content TEXT, publishing TEXT, variables TEXT,
        document_revision INTEGER, document_cloud_version INTEGER,
        document_digest TEXT, status TEXT, created_at INTEGER, updated_at INTEGER,
        PRIMARY KEY (user_id, id)
      );\`);
      db.exec(readFileSync("migrations/040_agent_turn_state.sql", "utf8"));
      db.exec(readFileSync("migrations/041_chat_session_tombstones.sql", "utf8"));
      db.exec(\`CREATE TABLE IF NOT EXISTS chat_session_write_locks (
        user_id TEXT NOT NULL, session_id TEXT NOT NULL, claim_id TEXT NOT NULL, claimed_until INTEGER NOT NULL,
        PRIMARY KEY (user_id, session_id)
      );\`);

      // Apply v3 migrations
      db.exec(readFileSync("migrations/042_v3_agent_chat.sql", "utf8"));
      db.exec(readFileSync("migrations/043_cleanup_legacy_agent_tables.sql", "utf8"));
      db.exec(readFileSync("scripts/post-deploy-cleanup-legacy-agent-tables.sql", "utf8"));
      db.exec(readFileSync("migrations/044_v3_agent_queue_and_steering.sql", "utf8"));

      // Assert legacy tables are dropped
      const legacyTurnTable = db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='chat_agent_turns'").get();
      if (legacyTurnTable) throw new Error("chat_agent_turns was not dropped");
      const legacySessionTable = db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='chat_sessions'").get();
      if (legacySessionTable) throw new Error("chat_sessions was not dropped");

      // Assert v3 tables exist
      const v3Turns = db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='chat_turns_v3'").get();
      if (!v3Turns) throw new Error("chat_turns_v3 was not created");
      const v3Sessions = db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='chat_sessions_v3'").get();
      if (!v3Sessions) throw new Error("chat_sessions_v3 was not created");
      const v3Messages = db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='chat_messages_v3'").get();
      if (!v3Messages) throw new Error("chat_messages_v3 was not created");
      const v3Queue = db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='chat_queued_submissions_v3'").get();
      if (!v3Queue) throw new Error("chat_queued_submissions_v3 was not created");
      const v3Steers = db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='chat_turn_steers_v3'").get();
      if (!v3Steers) throw new Error("chat_turn_steers_v3 was not created");

      // Assert new columns on chat_sessions_v3 and chat_turns_v3
      const sessionCols = db.query("PRAGMA table_info(chat_sessions_v3)").all() as any[];
      if (!sessionCols.some(c => c.name === "queue_revision")) throw new Error("queue_revision missing");

      const turnCols = db.query("PRAGMA table_info(chat_turns_v3)").all() as any[];
      if (!turnCols.some(c => c.name === "source_queue_id")) throw new Error("source_queue_id missing");
      if (!turnCols.some(c => c.name === "model_preference")) throw new Error("model_preference missing");
      if (!turnCols.some(c => c.name === "reasoning_effort")) throw new Error("reasoning_effort missing");
      if (!turnCols.some(c => c.name === "user_prompt")) throw new Error("user_prompt missing");
      if (!turnCols.some(c => c.name === "attachments")) throw new Error("attachments missing");

      // Test active turn constraint still holds
      db.exec("INSERT INTO chat_turns_v3 (user_id, turn_id, session_id, draft_id, status, input_hash, base_draft_version, base_draft_digest) VALUES ('u', 't1', 's1', 'd1', 'running', 'h1', 1, 'abcd1234')");
      try {
        db.exec("INSERT INTO chat_turns_v3 (user_id, turn_id, session_id, draft_id, status, input_hash, base_draft_version, base_draft_digest) VALUES ('u', 't2', 's1', 'd1', 'queued', 'h2', 1, 'abcd1234')");
        throw new Error("Should have violated one-active-turn constraint");
      } catch (err) {
        if (!String(err).includes("UNIQUE constraint failed")) throw err;
      }

      db.close();
    `
    expect(() => execFileSync("bun", ["-e", verify], { cwd: root, stdio: "pipe" })).not.toThrow()
  })
})
