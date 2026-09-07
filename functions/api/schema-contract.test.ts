// @vitest-environment node
import { readFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

describe("D1 schema contract", () => {
  it("keeps snapshot column names aligned between the canonical schema and upgrade migration", () => {
    const root = process.cwd()
    const schema = readFileSync(join(root, "schema.sql"), "utf8")
    const migration = readFileSync(join(root, "migrations/033_snapshot_node_count_and_save_receipts.sql"), "utf8")

    expect(schema).toMatch(/CREATE TABLE IF NOT EXISTS version_snapshots[\s\S]*node_count INTEGER NOT NULL/)
    expect(migration).toContain("RENAME COLUMN block_count TO node_count")
    expect(schema).toContain("CREATE TABLE IF NOT EXISTS draft_save_receipts")
  })

  it("keeps the subscription lifecycle indexes executable and aligned with the canonical schema", () => {
    const root = process.cwd()
    const schema = readFileSync(join(root, "schema.sql"), "utf8")
    const migration = readFileSync(join(root, "migrations/039_subscription_indexes.sql"), "utf8")
    const workflow = readFileSync(join(root, ".github/workflows/web.yml"), "utf8")

    const expectedIndexes = [
      "idx_subscriptions_user_lookup",
      "idx_subscriptions_status",
      "idx_users_dodo_customer_id",
      "idx_idempotency_keys_status_updated",
    ]

    for (const index of expectedIndexes) {
      expect(migration).toContain(`CREATE INDEX IF NOT EXISTS ${index}`)
      expect(schema).toContain(`CREATE INDEX IF NOT EXISTS ${index}`)
    }

    // Model the relevant schema after migrations 001, 024, and 036 have run.
    // Running 039 twice proves its IF NOT EXISTS clauses are retry-safe.
    const verifyWithBunSqlite = `
      import { readFileSync } from "node:fs";
      import { Database } from "bun:sqlite";

      const database = new Database(":memory:");
      database.exec(\`
        CREATE TABLE users (id TEXT PRIMARY KEY, dodo_customer_id TEXT, deleted_at INTEGER);
        CREATE TABLE subscriptions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          status TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          deleted_at INTEGER,
          last_event_at INTEGER,
          last_event_id TEXT
        );
        CREATE TABLE idempotency_keys (
          key TEXT PRIMARY KEY,
          status TEXT NOT NULL,
          updated_at INTEGER,
          deleted_at INTEGER
        );
      \`);

      const migration = readFileSync("migrations/039_subscription_indexes.sql", "utf8");
      database.exec(migration);
      database.exec(migration);

      const expectedIndexes = {
        idx_subscriptions_user_lookup: ["user_id", "deleted_at", "created_at"],
        idx_subscriptions_status: ["status"],
        idx_users_dodo_customer_id: ["dodo_customer_id"],
        idx_idempotency_keys_status_updated: ["status", "updated_at"],
      };

      for (const [name, expectedColumns] of Object.entries(expectedIndexes)) {
        const columns = database
          .query(\`SELECT name FROM pragma_index_info('\${name}') ORDER BY seqno\`)
          .all()
          .map((row) => row.name);
        if (JSON.stringify(columns) !== JSON.stringify(expectedColumns)) {
          throw new Error(\`Unexpected columns for \${name}: \${JSON.stringify(columns)}\`);
        }
      }

      const partialIndex = database
        .query("SELECT sql FROM sqlite_master WHERE name = 'idx_users_dodo_customer_id'")
        .get();
      if (!partialIndex.sql.includes("WHERE dodo_customer_id IS NOT NULL")) {
        throw new Error("Customer lookup index is no longer partial");
      }
      database.close();
    `
    expect(() => execFileSync("bun", ["-e", verifyWithBunSqlite], { cwd: root, stdio: "pipe" })).not.toThrow()

    expect(workflow).toContain("bun run d1:verify:subscription-lifecycle -- --remote")
    expect(workflow.indexOf("d1:verify:subscription-lifecycle")).toBeLessThan(workflow.indexOf("pages deploy dist/"))
  })

})
