// @vitest-environment node
import { DatabaseSync } from "node:sqlite"
import { readFileSync } from "node:fs"
import { afterEach, expect, it, vi } from "vitest"
vi.mock("../utils/rate-limit", () => ({ isRateLimitedWithBinding: vi.fn(async () => ({ limited: false })), isRateLimited: vi.fn(async () => ({ limited: false })) }))
vi.mock("../utils/auth", () => ({ getContextSessionUser: vi.fn(async () => ({ user: { id: "u" } })), getSessionUser: vi.fn(async () => ({ user: { id: "u" } })), isAdminUser: vi.fn(() => true) }))
import { handleDraftPut, handleDraftGet } from "./[id]"
import { deleteDraftResources } from "../utils/drafts"
import { handleSnapshotSave, handleSnapshotList } from "./[id]/snapshots/index"
import { onRequestPost as migrate } from "../admin/migrate-v2-content"
import { onRequestPost as reindex } from "../admin/reindex-v2"
import { onRequestPost as cleanupVersions } from "../admin/cleanup-draft-versions"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "../../../src/editor/document/schema"

const opened: DatabaseSync[] = []
afterEach(() => { for (const db of opened.splice(0)) db.close(); vi.restoreAllMocks() })
const document = () => ({ version: 2, schemaRevision: 2, id: "A", title: "audit", content: [{ id: "p", type: "p", children: [{ text: "original" }] }], publishing: {}, variables: [], createdAt: "2026-10-02T00:00:00Z", updatedAt: "2026-10-02T00:00:00Z" })
const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
const session = { user: { id: "u" } } as never
const request = (payload: unknown) => new Request("https://example.com/api/drafts/A", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })
const oldKey = "drafts/u/A/versions/acknowledged.json"

/** Real SQLite executes the D1 statements, including transactions and guards. */
function server(initial = true) {
  const sql = new DatabaseSync(":memory:")
  opened.push(sql)
  sql.exec(readFileSync(new URL("../../../schema.sql", import.meta.url), "utf8"))
  sql.exec(readFileSync(new URL("../../../migrations/048_unified_agent_cloud.sql", import.meta.url), "utf8"))
  sql.exec(readFileSync(new URL("../../../migrations/049_agent_template_history_guards.sql", import.meta.url), "utf8"))
  sql.prepare("INSERT INTO users (id, email, created_at, updated_at) VALUES ('u', 'u@example.test', 0, 0)").run()
  const objects = new Map<string, string>([[oldKey, JSON.stringify(document())]])
  const beforePut = vi.fn(async () => {})
  type Statement = { query: string; args: Array<string | number | null>; bind(...args: Array<string | number | null>): Statement; first(): Promise<unknown>; all(): Promise<unknown>; run(): Promise<unknown> }
  const db = {
    prepare(query: string): Statement {
      return { query, args: [], bind(...args) { this.args = args; return this },
        async first() { return sql.prepare(this.query).get(...this.args) ?? null },
        async all() { return { results: sql.prepare(this.query).all(...this.args) } },
        async run() { const result = sql.prepare(this.query).run(...this.args); return { meta: { changes: Number(result.changes) } } },
      }
    },
    batch: vi.fn(async (statements: Statement[]) => {
      sql.exec("BEGIN")
      try {
        const results = statements.map(statement => {
          const results = sql.prepare(statement.query).all(...statement.args)
          return { results, meta: { changes: Number(sql.prepare("SELECT changes() AS n").get()!.n) } }
        })
        sql.exec("COMMIT")
        return results
      } catch (error) { sql.exec("ROLLBACK"); throw error }
    }),
  }
  const bucket = {
    put: vi.fn(async (key: string, value: string) => { objects.set(key, value); await beforePut() }),
    get: vi.fn(async (key: string) => objects.has(key) ? { json: async () => JSON.parse(objects.get(key)!), uploaded: new Date(), key } : null),
    delete: vi.fn(async (keys: string | string[]) => { for (const key of typeof keys === "string" ? [keys] : keys) objects.delete(key) }),
    list: vi.fn(async (options?: { prefix?: string }) => ({ objects: [...objects.keys()].filter(key => !options?.prefix || key.startsWith(options.prefix)).map(key => ({ key, uploaded: new Date(0) })), truncated: false })),
  }
  if (initial) {
    sql.prepare("INSERT INTO drafts (id, user_id, title, updated_at, created_at, version, node_count, document_version, object_key) VALUES ('A', 'u', 'audit', 0, 0, 1, 1, 2, ?)").run(oldKey)
    sql.prepare("INSERT INTO draft_commits (object_key, draft_id, user_id, version, committed_at) VALUES (?, 'A', 'u', 1, 0)").run(oldKey)
  }
  const env = { DB: db, DATA_BUCKET: bucket } as never
  const get = () => handleDraftGet(new Request("https://example.com/api/drafts/A"), env, "A", session, logger as never)
  const put = (payload = document(), clientVersion: number | undefined = 1, mutationId = "mutation-a") => handleDraftPut(request({ ...payload, clientVersion, mutationId }), env, "A", session, logger as never)
  const admin = (body: unknown = {}) => ({ request: request(body), env, data: { logger } }) as never
  return { sql, db, bucket, objects, env, beforePut, get, put, admin }
}

it("replays one complete mutation and rejects changed payload reuse", async () => {
  const s = server()
  expect((await s.put()).status).toBe(200)
  expect(await (await s.put()).json()).toMatchObject({ version: 2, replayed: true })
  expect((await s.put({ ...document(), updatedAt: "changed" })).status).toBe(409)
  expect(s.sql.prepare("SELECT version FROM drafts").get()!.version).toBe(2)
})

it("migration backfills legacy-layout commit evidence and converts history timestamps once", () => {
  const s = server()
  s.sql.exec("DROP TABLE draft_commits; DROP TABLE draft_tombstones; UPDATE drafts SET object_key = NULL")
  s.sql.exec("INSERT INTO version_snapshots (id, user_id, draft_id, timestamp, title, node_count, created_at) VALUES ('old', 'u', 'A', 1700000000, 'old', 1, 1700000000)")
  const migration = readFileSync(new URL("../../../migrations/047_document_commit_integrity.sql", import.meta.url), "utf8")
  s.sql.exec(migration)
  s.sql.exec(migration)
  expect(s.sql.prepare("SELECT object_key, version FROM draft_commits").get()).toMatchObject({ object_key: "drafts/u/A/draft.json", version: 1 })
  expect(s.sql.prepare("SELECT timestamp, created_at FROM version_snapshots").get()).toMatchObject({ timestamp: 1700000000000, created_at: 1700000000000 })
})

it("commits the pointer, receipt and immutable commit manifest atomically", async () => {
  const s = server()
  s.db.batch.mockRejectedValueOnce(new Error("D1 failed"))
  expect((await s.put()).status).toBe(500)
  expect(s.sql.prepare("SELECT object_key FROM drafts").get()!.object_key).toBe(oldKey)
  expect(s.sql.prepare("SELECT COUNT(*) AS n FROM draft_save_receipts").get()!.n).toBe(0)
  expect(s.objects.has(oldKey)).toBe(true)
})

it("lost D1 acknowledgement preserves a committed version after the pointer advances", async () => {
  const s = server()
  const batch = s.db.batch.getMockImplementation()!
  s.db.batch.mockImplementationOnce(async statements => {
    await batch(statements)
    s.sql.prepare("UPDATE drafts SET object_key = 'another-pointer', version = version + 1").run()
    throw new Error("acknowledgement lost")
  })
  expect((await s.put()).status).toBe(500)
  const commit = s.sql.prepare("SELECT object_key FROM draft_commits WHERE version = 2").get()!
  expect(s.objects.has(commit.object_key as string)).toBe(true)
})

it("concurrent different content under one mutation cannot both commit", async () => {
  const s = server()
  const results = await Promise.all([s.put(), s.put({ ...document(), title: "different" })])
  expect(results.map(result => result.status).sort()).toEqual([200, 409])
  expect(s.sql.prepare("SELECT COUNT(*) AS n FROM draft_save_receipts").get()!.n).toBe(1)
})

it("saves 501 blocks and a block larger than the former 256 KB cap", async () => {
  const s = server()
  const d = { ...document(), content: Array.from({ length: 501 }, (_, index) => ({ id: `p${index}`, type: "p", children: [{ text: index === 0 ? "x".repeat(256001) : "" }] })) }
  expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(d).success).toBe(true)
  expect((await s.put(d)).status).toBe(200)
})

it("client and server reject the same aggregate overflow", async () => {
  const s = server()
  const d = { ...document(), content: Array.from({ length: 90 }, (_, i) => ({ id: `p${i}`, type: "p", children: [{ text: "x".repeat(240000) }] })) }
  expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(d).success).toBe(false)
  expect((await s.put(d)).status).toBe(413)
})

it("snapshots support a savable document larger than the former 2 MB cap", async () => {
  const s = server()
  const d = { ...document(), content: Array.from({ length: 10 }, (_, i) => ({ id: `p${i}`, type: "p", children: [{ text: "x".repeat(220000) }] })) }
  expect((await s.put(d)).status).toBe(200)
  expect((await handleSnapshotSave(request({ id: "snapshot", data: d }), s.env, "A", session, logger as never)).status).toBe(200)
})

it("trash during upload prevents the final commit", async () => {
  const s = server()
  s.beforePut.mockImplementation(async () => { s.sql.exec("UPDATE drafts SET trashed_at = 1 WHERE id = 'A'") })
  expect((await s.put()).status).toBe(409)
  expect(s.sql.prepare("SELECT version FROM drafts").get()!.version).toBe(1)
})

it("a failed deletion transaction preserves all readable object bytes", async () => {
  const s = server()
  s.db.batch.mockRejectedValueOnce(new Error("D1 failed"))
  await expect(deleteDraftResources(s.db as never, s.bucket as never, ["A"], "u", "u")).rejects.toThrow("D1 failed")
  expect((await s.get()).status).toBe(200)
  expect(s.bucket.delete).not.toHaveBeenCalled()
})

it("permanent deletion prevents both stale updates and ID recreation", async () => {
  const s = server()
  await deleteDraftResources(s.db as never, s.bucket as never, ["A"], "u", "u")
  expect((await s.put(document(), 99)).status).toBe(410)
  expect((await s.put(document(), undefined, "mutation-new")).status).toBe(410)
  expect((await s.get()).status).toBe(404)
})

it("tombstones resume failed R2 cleanup including draft-owned image bytes", async () => {
  const s = server()
  const asset = "drafts/u/A/images/image-id"
  s.objects.set(asset, "image bytes")
  s.bucket.delete.mockRejectedValueOnce(new Error("R2 failed"))
  await expect(deleteDraftResources(s.db as never, s.bucket as never, ["A"], "u", "u")).rejects.toThrow("R2 failed")
  expect((await s.put()).status).toBe(410)
  expect(s.objects.has(asset)).toBe(true)
  await expect(deleteDraftResources(s.db as never, s.bucket as never, ["A"], "u", "u")).resolves.toBe("ok")
  expect(s.objects.size).toBe(0)
})

it("an in-flight upload cannot commit after deletion", async () => {
  const s = server()
  s.beforePut.mockImplementation(async () => { await deleteDraftResources(s.db as never, s.bucket as never, ["A"], "u", "u") })
  expect((await s.put()).status).toBe(409)
  expect((await s.get()).status).toBe(404)
})

it("missing rows reject updates with a stale expected version", async () => {
  const s = server(false)
  expect((await s.put(document(), 99)).status).toBe(409)
})

it("rejects identity mismatch and identifies corrupt V2 separately from legacy", async () => {
  const s = server()
  for (const broken of [{ ...document(), id: "B" }, { ...document(), content: "corrupt" }]) {
    s.objects.set(oldKey, JSON.stringify(broken))
    const response = await s.get()
    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({ code: "CORRUPT_DOCUMENT" })
  }
})

it("snapshot IDs are immutable, with idempotent replays and millisecond history", async () => {
  const s = server()
  const body = { id: "snapshot", type: "manual_save", data: document() }
  expect((await handleSnapshotSave(request(body), s.env, "A", session, logger as never)).status).toBe(200)
  expect((await handleSnapshotSave(request(body), s.env, "A", session, logger as never)).status).toBe(200)
  expect((await handleSnapshotSave(request({ ...body, data: { ...document(), title: "changed" } }), s.env, "A", session, logger as never)).status).toBe(409)
  const list = await handleSnapshotList(request({}), s.env, "A", session, logger as never)
  expect((await list.json()).snapshots[0].timestamp).toBeGreaterThan(100_000_000_000)
})

it("concurrent canonical migrations cannot delete the winning object", async () => {
  const s = server()
  s.objects.set(oldKey, JSON.stringify({ ...document(), schemaRevision: 1 }))
  const results = await Promise.all([migrate(s.admin()), migrate(s.admin())])
  expect(results.every(result => result.status === 200)).toBe(true)
  expect((await s.get()).status).toBe(200)
  const pointer = s.sql.prepare("SELECT object_key FROM drafts").get()!.object_key as string
  expect(s.objects.has(pointer)).toBe(true)
})

it("cleanup rechecks the live pointer and preserves committed recovery evidence", async () => {
  const s = server()
  const next = "drafts/u/A/versions/new.json"
  s.objects.set(next, JSON.stringify(document()))
  s.bucket.list.mockImplementationOnce(async () => {
    s.sql.prepare("UPDATE drafts SET object_key = ?").run(next)
    return { objects: [{ key: next, uploaded: new Date(0) }, { key: oldKey, uploaded: new Date(0) }], truncated: false }
  })
  expect((await cleanupVersions(s.admin({ draftId: "A" }))).status).toBe(200)
  expect(s.objects.has(next)).toBe(true)
  expect(s.objects.has(oldKey)).toBe(true)
})

it("reindex persists canonical recovery, ignores orphan uploads and advances CAS", async () => {
  const s = server()
  s.sql.exec("UPDATE drafts SET version = 10; UPDATE draft_commits SET version = 10; DELETE FROM drafts")
  s.objects.set(oldKey, JSON.stringify({ ...document(), schemaRevision: 1 }))
  s.objects.set("drafts/u/A/versions/orphan.json", JSON.stringify({ ...document(), title: "REJECTED" }))
  expect((await reindex(s.admin())).status).toBe(200)
  const response = await s.get()
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ schemaRevision: 2, title: "audit", _version: 11 })
  expect((await s.put(document(), 1)).status).toBe(409)
})

it("lists every committed save as a version and reads any of them back", async () => {
  const { handleVersionList, handleVersionGet } = await import("../_services/drafts/versions/service")
  const s = server()
  const edited = { ...document(), content: [{ id: "p", type: "p", children: [{ text: "edited" }] }] }
  expect((await s.put(edited, 1, "mutation-edit-1")).status).toBe(200)
  const again = { ...document(), content: [{ id: "p", type: "p", children: [{ text: "edited again" }] }] }
  expect((await s.put(again, 2, "mutation-edit-2")).status).toBe(200)
  const commits = s.sql.prepare("SELECT version, actor_type FROM draft_commits ORDER BY version").all()
  expect(commits).toEqual([{ version: 1, actor_type: null }, { version: 2, actor_type: "user" }, { version: 3, actor_type: "user" }])

  const list = (query = "") => handleVersionList(new Request(`https://example.com/api/drafts/A/versions${query}`), s.env, "A", session, logger as never)
  const grouped = await (await list()).json() as { currentVersion: number; versions: Array<Record<string, unknown>> }
  expect(grouped.currentVersion).toBe(3)
  // The two quick saves fold into one editing session above the original.
  expect(grouped.versions).toMatchObject([
    { version: 3, fromVersion: 2, versionCount: 2, actor: { type: "user" }, summary: "Edited" },
    { version: 1, versionCount: 1 },
  ])
  const each = await (await list("?group=0&limit=2")).json() as { versions: Array<{ version: number }>; nextCursor?: string }
  expect(each.versions.map(entry => entry.version)).toEqual([3, 2])
  expect(each.nextCursor).toBe("2")
  const rest = await (await list("?group=0&before=2")).json() as { versions: Array<{ version: number }>; nextCursor?: string }
  expect(rest.versions.map(entry => entry.version)).toEqual([1])
  expect(rest.nextCursor).toBeUndefined()

  const read = await handleVersionGet(new Request("https://example.com/api/drafts/A/versions/2"), s.env, "A", "2", session, logger as never)
  expect(read.status).toBe(200)
  expect(await read.json()).toMatchObject({ version: 2, document: { content: [{ children: [{ text: "edited" }] }] } })
  const missing = await handleVersionGet(new Request("https://example.com/api/drafts/A/versions/9"), s.env, "A", "9", session, logger as never)
  expect(missing.status).toBe(404)
})
