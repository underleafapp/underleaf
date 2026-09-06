// @vitest-environment node
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

describe("durable agent turn migrations", () => {
  it("keeps turn state and deletion tombstones deployable before Functions", () => {
    const root = process.cwd()
    const schema = readFileSync(join(root, "schema.sql"), "utf8")
    const workflow = readFileSync(join(root, ".github/workflows/web.yml"), "utf8")
    expect(schema).toContain("CREATE TABLE IF NOT EXISTS chat_agent_turns")
    expect(schema).toContain("CREATE TABLE IF NOT EXISTS chat_session_tombstones")
    expect(schema).toContain("CREATE TRIGGER IF NOT EXISTS tombstone_deleted_chat_session")
    expect(workflow).toContain("wrangler d1 migrations apply underleaf --remote")
    expect(workflow.indexOf("wrangler d1 migrations apply underleaf --remote")).toBeLessThan(workflow.indexOf("pages deploy dist/"))

    const verify = `
      import { readFileSync } from "node:fs";
      import { Database } from "bun:sqlite";
      const db = new Database(":memory:");
      db.exec(\`CREATE TABLE chat_sessions (
        id TEXT NOT NULL, user_id TEXT NOT NULL, draft_id TEXT, title TEXT,
        messages TEXT, content TEXT, publishing TEXT, variables TEXT,
        document_revision INTEGER, document_cloud_version INTEGER,
        document_digest TEXT, status TEXT, created_at INTEGER, updated_at INTEGER,
        revision INTEGER, turn_index INTEGER, lessons TEXT,
        agent_continuation_token TEXT, agent_continuation_reason TEXT,
        agent_continuation_count INTEGER, agent_continuation_expires_at INTEGER,
        agent_continuation_claim_id TEXT, agent_continuation_claimed_until INTEGER,
        PRIMARY KEY (user_id, id)
      );\`);
      db.exec(readFileSync("migrations/040_agent_turn_state.sql", "utf8"));
      db.exec(readFileSync("migrations/041_chat_session_tombstones.sql", "utf8"));
      db.exec("INSERT INTO chat_sessions (id,user_id,title,messages,content,publishing,variables,status,created_at,updated_at,revision,turn_index,agent_continuation_count,compilation_fix_count) VALUES ('s','u','t','[]','[]','{}','[]','active',0,0,1,0,0,0)");
      db.exec("DELETE FROM chat_sessions WHERE user_id='u' AND id='s'");
      const tombstone = db.query("SELECT 1 AS present FROM chat_session_tombstones WHERE user_id='u' AND session_id='s'").get();
      if (!tombstone) throw new Error("session deletion was not tombstoned");
      db.close();
    `
    expect(() => execFileSync("bun", ["-e", verify], { cwd: root, stdio: "pipe" })).not.toThrow()
  })
})
