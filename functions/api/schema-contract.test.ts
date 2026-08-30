// @vitest-environment node
import { readFileSync } from "node:fs"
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
})
