// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestPost } from "./migrate"

vi.mock("../utils/auth", () => ({
  getSessionUser: vi.fn(),
}))

import { getSessionUser } from "../utils/auth"

type DbCall = { sql: string; values: unknown[] }

interface DbConfig {
  runChanges?: (sql: string, values: unknown[]) => number | Error
  allResults?: (sql: string) => unknown[]
}

function makeDb(config: DbConfig = {}) {
  const calls: DbCall[] = []
  const prepare = vi.fn().mockImplementation((sql: string) => {
    return {
      bind: (...values: unknown[]) => {
        calls.push({ sql, values })
        return {
          run: vi.fn().mockImplementation(() => {
            const changes = config.runChanges ? config.runChanges(sql, values) : 0
            if (changes instanceof Error) return Promise.reject(changes)
            return Promise.resolve({ meta: { changes } })
          }),
          all: config.allResults
            ? vi.fn().mockResolvedValue({ results: config.allResults(sql) })
            : vi.fn().mockRejectedValue(new Error("no such table")),
        }
      },
    }
  })
  return { db: { prepare } as unknown as D1Database, calls }
}

function makeContext(overrides: Record<string, unknown> = {}) {
  return {
    request: new Request("https://example.com/api/sessions/migrate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ anonymousId: "anon-123" }),
    }),
    env: { DB: makeDb().db },
    data: {},
    params: {},
    waitUntil: vi.fn(),
    ...overrides,
  } as any
}

const DRAFT_IDS = [{ id: "draft-1" }, { id: "draft-2" }]

// A successful draft flip changes exactly the rows still bound to the
// anonymous id — i.e. the draft ids bound to the statement (values[2..]).
const noDraftChanges = (sql: string, values: unknown[]) => {
  if (sql.includes("UPDATE drafts SET user_id")) return values.slice(2).length
  if (sql.includes("UPDATE version_snapshots")) return 1
  return 0
}

function makeBucket(overrides: Partial<{ get: ReturnType<typeof vi.fn>; put: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> }> = {}) {
  return {
    get: vi.fn().mockResolvedValue({ body: new ReadableStream(), httpMetadata: { contentType: "application/json" } }),
    put: vi.fn().mockResolvedValue(undefined),
    delete: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as R2Bucket
}

describe("sessions/migrate onRequestPost", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getSessionUser).mockResolvedValue({
      user: { id: "auth-user-1", email: "a@b.com", name: "Auth User" },
    } as any)
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce(null)
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(401)
  })

  it("returns 400 when anonymousId is missing", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/sessions/migrate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
  })

  it("returns 0 when anonymousId matches authenticated user", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "same-user", email: "a@b.com", name: "Same" },
    } as any)
    const ctx = makeContext({
      request: new Request("https://example.com/api/sessions/migrate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ anonymousId: "same-user" }),
      }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.migrated).toBe(0)
  })

  it("migrates sessions and uploads from anonymous to authenticated user", async () => {
    const { db, calls } = makeDb({
      runChanges: (sql) => (sql.includes("UPDATE chat_sessions") || sql.includes("UPDATE uploads") ? 3 : 0),
      allResults: () => DRAFT_IDS,
    })
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.migrated).toBe(6)
    // No DATA_BUCKET means the draft migration must be skipped, not half-done.
    expect(body.draftsSkipped).toBe(true)
    expect(body.draftsFailed).toEqual([])
    expect(body.objectsMoved).toBe(0)

    const sqls = calls.map(c => c.sql)
    expect(sqls.filter(s => s.includes("UPDATE chat_sessions"))).toHaveLength(1)
    expect(sqls.filter(s => s.includes("UPDATE uploads"))).toHaveLength(1)
    expect(sqls.some(s => s.includes("UPDATE drafts SET user_id"))).toBe(false)
  })

  it("still migrates chat sessions when the uploads table is missing", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      const { db, calls } = makeDb({
        runChanges: (sql) => (sql.includes("UPDATE chat_sessions") ? 3 : new Error("no such table: uploads")),
      })
      const ctx = makeContext({ env: { DB: db } })
      const response = await onRequestPost(ctx)
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.migrated).toBe(3)
      const sqls = calls.map(c => c.sql)
      expect(sqls.filter(s => s.includes("UPDATE chat_sessions"))).toHaveLength(1)
      expect(sqls.filter(s => s.includes("UPDATE uploads"))).toHaveLength(1)
    } finally {
      consoleSpy.mockRestore()
    }
  })

  it("returns 0 migrated when no sessions match", async () => {
    const { db } = makeDb({ runChanges: () => 0 })
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestPost(ctx)
    const body = await response.json()
    expect(body.migrated).toBe(0)
  })

  it("migrates drafts and their R2 objects from anonymous to authenticated user", async () => {
    const { db, calls } = makeDb({
      runChanges: noDraftChanges,
      allResults: () => DRAFT_IDS,
    })
    const bucket = makeBucket()
    const ctx = makeContext({ env: { DB: db, DATA_BUCKET: bucket } })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    // chat (0) + uploads (0) + draft rows (2) + snapshots (1)
    expect(body.migrated).toBe(3)
    expect(body.objectsMoved).toBe(2)
    expect(body.draftsSkipped).toBe(false)
    expect(body.draftsFailed).toEqual([])

    const sqls = calls.map(c => c.sql)
    expect(sqls.filter(s => s === "SELECT id FROM drafts WHERE user_id = ?")).toHaveLength(1)
    const draftUpdate = sqls.filter(s => s.includes("UPDATE drafts SET user_id"))
    expect(draftUpdate).toHaveLength(1)
    expect(draftUpdate[0]).toContain("id IN (?, ?)")
    const draftBindings = calls.find(c => c.sql.includes("UPDATE drafts SET user_id"))!.values
    expect(draftBindings).toEqual(["auth-user-1", "anon-123", "draft-1", "draft-2"])
    // Snapshot rows are re-owned only for drafts the authenticated user owns,
    // derived from the drafts table — the statement binds no draft ids.
    const snapshotUpdate = calls.find(c => c.sql.includes("UPDATE version_snapshots"))!
    expect(snapshotUpdate.sql).toContain("draft_id IN (SELECT id FROM drafts WHERE user_id = ?)")
    expect(snapshotUpdate.values).toEqual(["auth-user-1", "anon-123", "auth-user-1"])

    expect(bucket.get).toHaveBeenCalledTimes(2)
    expect(bucket.put).toHaveBeenCalledWith(
      "drafts/auth-user-1/draft-1/draft.json",
      expect.any(ReadableStream),
      expect.any(Object),
    )
    expect(bucket.put).toHaveBeenCalledWith(
      "drafts/auth-user-1/draft-2/draft.json",
      expect.any(ReadableStream),
      expect.any(Object),
    )
    expect(bucket.delete).toHaveBeenCalledTimes(2)
  })

  it("skips the row flip for a draft whose object move failed", async () => {
    const { db, calls } = makeDb({
      runChanges: noDraftChanges,
      allResults: () => DRAFT_IDS,
    })
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      const bucket = makeBucket({
        get: vi.fn().mockResolvedValueOnce({ body: new ReadableStream(), httpMetadata: { contentType: "application/json" } })
          .mockRejectedValueOnce(new Error("network down")),
      })
      const ctx = makeContext({ env: { DB: db, DATA_BUCKET: bucket } })
      const response = await onRequestPost(ctx)
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.migrated).toBe(2)
      expect(body.objectsMoved).toBe(1)
      expect(body.draftsSkipped).toBe(false)
      expect(body.draftsFailed).toEqual(["draft-2"])

      const draftUpdate = calls.find(c => c.sql.includes("UPDATE drafts SET user_id"))!
      expect(draftUpdate.sql).toContain("id IN (?)")
      // Only the successfully moved draft is re-owned; the failed one stays
      // under the anonymous id where it remains readable.
      expect(draftUpdate.values).toEqual(["auth-user-1", "anon-123", "draft-1"])
      // The failed draft's snapshots must stay with it: the snapshot re-own
      // derives its draft set from the drafts table, so a draft whose row
      // never flipped cannot have its history flipped either.
      const snapshotUpdate = calls.find(c => c.sql.includes("UPDATE version_snapshots"))!
      expect(snapshotUpdate.sql).toContain("draft_id IN (SELECT id FROM drafts WHERE user_id = ?)")
      expect(snapshotUpdate.values).toEqual(["auth-user-1", "anon-123", "auth-user-1"])
      expect(bucket.delete).toHaveBeenCalledTimes(1)
      expect(bucket.delete).toHaveBeenCalledWith("drafts/anon-123/draft-1/draft.json")
    } finally {
      consoleSpy.mockRestore()
    }
  })

  it("flips the row when the draft has no R2 object to move", async () => {
    const { db, calls } = makeDb({
      runChanges: noDraftChanges,
      allResults: () => [{ id: "draft-1" }],
    })
    const bucket = makeBucket({ get: vi.fn().mockResolvedValue(null) })
    const ctx = makeContext({ env: { DB: db, DATA_BUCKET: bucket } })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.migrated).toBe(2)
    expect(body.objectsMoved).toBe(0)
    expect(body.draftsFailed).toEqual([])

    const draftUpdate = calls.find(c => c.sql.includes("UPDATE drafts SET user_id"))!
    expect(draftUpdate.values).toEqual(["auth-user-1", "anon-123", "draft-1"])
    expect(bucket.put).not.toHaveBeenCalled()
    expect(bucket.delete).not.toHaveBeenCalled()
  })

  it("flips the row when the source delete fails after a successful copy", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    try {
      const { db, calls } = makeDb({
        runChanges: noDraftChanges,
        allResults: () => [{ id: "draft-1" }],
      })
      const bucket = makeBucket({ delete: vi.fn().mockRejectedValue(new Error("delete boom")) })
      const ctx = makeContext({ env: { DB: db, DATA_BUCKET: bucket } })
      const response = await onRequestPost(ctx)
      expect(response.status).toBe(200)
      const body = await response.json()
      // The object already lives at the authenticated key, so the migration
      // still succeeds; the leftover anonymous copy is only garbage.
      expect(body.migrated).toBe(2)
      expect(body.objectsMoved).toBe(1)
      expect(body.draftsFailed).toEqual([])
      expect(calls.some(c => c.sql.includes("UPDATE drafts SET user_id"))).toBe(true)
    } finally {
      warnSpy.mockRestore()
    }
  })

  it("does not re-own drafts when the R2 bucket is unavailable", async () => {
    const { db, calls } = makeDb({
      runChanges: (sql) => (sql.includes("UPDATE chat_sessions") || sql.includes("UPDATE uploads") ? 2 : 0),
      allResults: () => [{ id: "draft-1" }],
    })
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.migrated).toBe(4)
    expect(body.draftsSkipped).toBe(true)
    expect(body.draftsFailed).toEqual([])
    // Rows stay under the anonymous id rather than flipping to a broken owner.
    expect(calls.some(c => c.sql.includes("UPDATE drafts SET user_id"))).toBe(false)
  })

  it("keeps migrating when listing anonymous drafts fails", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      const { db, calls } = makeDb({
        runChanges: (sql) => (sql.includes("UPDATE chat_sessions") || sql.includes("UPDATE uploads") ? 2 : 0),
      })
      const ctx = makeContext({ env: { DB: db, DATA_BUCKET: makeBucket() } })
      const response = await onRequestPost(ctx)
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.migrated).toBe(4)
      expect(body.draftsSkipped).toBe(true)
      expect(calls.some(c => c.sql.includes("UPDATE drafts SET user_id"))).toBe(false)
    } finally {
      consoleSpy.mockRestore()
    }
  })

  it("still migrates uploads and drafts when the chat_sessions table is missing", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      const { db, calls } = makeDb({
        runChanges: (sql, values) => sql.includes("UPDATE chat_sessions") ? new Error("no such table: chat_sessions") : noDraftChanges(sql, values),
        allResults: () => DRAFT_IDS,
      })
      const ctx = makeContext({ env: { DB: db, DATA_BUCKET: makeBucket() } })
      const response = await onRequestPost(ctx)
      expect(response.status).toBe(200)
      const body = await response.json()
      // uploads (0) + draft rows (2) + snapshots (1); the chat re-own failure
      // is tolerated so the draft migration still runs.
      expect(body.migrated).toBe(3)
      expect(body.draftsSkipped).toBe(false)
      expect(body.draftsFailed).toEqual([])
      expect(calls.some(c => c.sql.includes("UPDATE chat_sessions"))).toBe(true)
    } finally {
      consoleSpy.mockRestore()
    }
  })

  it("surfaces a failed draft row flip as draftsFailed and keeps the migration running", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      const { db, calls } = makeDb({
        runChanges: (sql) => sql.includes("UPDATE drafts SET user_id") ? new Error("D1 down") : noDraftChanges(sql),
        allResults: () => DRAFT_IDS,
      })
      const ctx = makeContext({ env: { DB: db, DATA_BUCKET: makeBucket() } })
      const response = await onRequestPost(ctx)
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.draftsSkipped).toBe(false)
      // Neither row flipped; both are reported so the client surfaces and
      // retries (on retry the copied objects are found missing at the source
      // key, so the rows flip without touching R2 again).
      expect(body.draftsFailed).toEqual(["draft-1", "draft-2"])
      // The objects were moved; only the snapshot re-own counted rows.
      expect(body.objectsMoved).toBe(2)
      expect(body.migrated).toBe(1)
      // Snapshot rows must not flip for unflipped drafts — the snapshot
      // statement derives its draft set from the drafts table.
      const snapshotUpdate = calls.find(c => c.sql.includes("UPDATE version_snapshots"))!
      expect(snapshotUpdate.sql).toContain("draft_id IN (SELECT id FROM drafts WHERE user_id = ?)")
      expect(snapshotUpdate.values).toEqual(["auth-user-1", "anon-123", "auth-user-1"])
    } finally {
      consoleSpy.mockRestore()
    }
  })

  it("does not count drafts as flipped when a concurrent sign-in already migrated them", async () => {
    // Every UPDATE succeeds but matches 0 rows (a second tab signed in
    // first and flipped the rows), so this boot must not be credited with
    // any migrated rows.
    const { db, calls } = makeDb({ allResults: () => DRAFT_IDS })
    const bucket = makeBucket()
    const ctx = makeContext({ env: { DB: db, DATA_BUCKET: bucket } })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.migrated).toBe(0)
    expect(body.draftsFailed).toEqual([])
    expect(body.draftsSkipped).toBe(false)
    // The overlap is harmless: the UPDATE still ran against all eligible ids.
    const draftUpdate = calls.find(c => c.sql.includes("UPDATE drafts SET user_id"))!
    expect(draftUpdate.values).toEqual(["auth-user-1", "anon-123", "draft-1", "draft-2"])
  })
})
