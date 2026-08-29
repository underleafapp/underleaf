// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ensureDraftIndexed, requireDraftAccess } from "./permissions"

function makeDb(existingOwners: Array<string | null> = []) {
  const first = vi.fn()
  for (const owner of existingOwners) {
    first.mockResolvedValueOnce(owner === null ? null : { user_id: owner })
  }
  first.mockResolvedValue(null)

  const run = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
  const selectBind = vi.fn().mockReturnValue({ first })
  const insertBind = vi.fn().mockReturnValue({ run })
  const prepare = vi.fn((sql: string) => {
    if (sql.includes("SELECT user_id FROM drafts")) return { bind: selectBind }
    if (sql.includes("INSERT INTO drafts")) return { bind: insertBind }
    throw new Error(`Unexpected SQL: ${sql}`)
  })

  return {
    db: { prepare } as unknown as D1Database,
    prepare,
    first,
    run,
    selectBind,
    insertBind,
  }
}

function makeBucket(entries: Record<string, unknown | Error | undefined>) {
  const get = vi.fn(async (key: string) => {
    if (!(key in entries)) return null
    const value = entries[key]
    return {
      json: value instanceof Error
        ? vi.fn().mockRejectedValue(value)
        : vi.fn().mockResolvedValue(value),
    }
  })
  return { bucket: { get } as unknown as R2Bucket, get }
}

describe("ensureDraftIndexed", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it("returns an existing indexed owner without touching R2", async () => {
    const { db } = makeDb(["owner-1"])
    const { bucket, get } = makeBucket({})

    await expect(ensureDraftIndexed(db, bucket, "draft-1", "caller-1", "caller-2"))
      .resolves.toBe("owner-1")
    expect(get).not.toHaveBeenCalled()
  })

  it("ignores empty candidate ids and indexes a fallback copy", async () => {
    const { db, insertBind } = makeDb([null])
    const { bucket, get } = makeBucket({
      "drafts/fallback/draft-1/draft.json": {
        title: "Recovered",
        blocks: [{ id: "a" }, { id: "b" }],
        selectedId: "b",
        pdfOptions: { pageNumbers: false },
        template: "report",
        agentSessionId: "session-1",
      },
    })

    await expect(ensureDraftIndexed(db, bucket, "draft-1", "", "fallback"))
      .resolves.toBe("fallback")

    expect(get).toHaveBeenCalledTimes(1)
    expect(get).toHaveBeenCalledWith("drafts/fallback/draft-1/draft.json")
    expect(insertBind).toHaveBeenCalledWith(
      "draft-1",
      "fallback",
      "Recovered",
      expect.any(Number),
      2,
      "b",
      JSON.stringify({ pageNumbers: false }),
      "report",
      "session-1",
      expect.any(Number),
      1,
    )
  })

  it("checks later identities when the first namespace has no object", async () => {
    const { db } = makeDb([null, null])
    const { bucket, get } = makeBucket({
      "drafts/second/draft-1/draft.json": { title: "Second", blocks: [] },
    })

    await expect(ensureDraftIndexed(db, bucket, "draft-1", "first", "second"))
      .resolves.toBe("second")

    expect(get.mock.calls.map(([key]) => key)).toEqual([
      "drafts/first/draft-1/draft.json",
      "drafts/second/draft-1/draft.json",
    ])
  })

  it("skips a corrupt R2 object and still tries the fallback identity", async () => {
    const { db } = makeDb([null, null])
    const { bucket } = makeBucket({
      "drafts/broken/draft-1/draft.json": new Error("invalid json"),
      "drafts/good/draft-1/draft.json": { title: "Good", blocks: [] },
    })

    await expect(ensureDraftIndexed(db, bucket, "draft-1", "broken", "good"))
      .resolves.toBe("good")
  })

  it("skips decoded R2 payloads that are not objects", async () => {
    for (const invalid of [null, [], "text", 42]) {
      const { db } = makeDb([null, null])
      const { bucket } = makeBucket({
        "drafts/bad/draft-1/draft.json": invalid,
        "drafts/good/draft-1/draft.json": { title: "Good", blocks: [] },
      })

      await expect(ensureDraftIndexed(db, bucket, "draft-1", "bad", "good"))
        .resolves.toBe("good")
    }
  })

  it("uses safe metadata defaults when a recoverable object is sparse", async () => {
    const { db, insertBind } = makeDb([null])
    const { bucket } = makeBucket({
      "drafts/u1/draft-1/draft.json": { blocks: "not-an-array" },
    })

    await expect(ensureDraftIndexed(db, bucket, "draft-1", "u1")).resolves.toBe("u1")

    expect(insertBind).toHaveBeenCalledWith(
      "draft-1",
      "u1",
      "Untitled",
      expect.any(Number),
      0,
      "",
      "{}",
      null,
      null,
      expect.any(Number),
      1,
    )
  })

  it("correctly indexes a V2 document with content array and version 2", async () => {
    const { db, insertBind } = makeDb([null])
    const { bucket } = makeBucket({
      "drafts/u1/draft-v2/draft.json": {
        version: 2,
        title: "V2 Doc",
        content: [{ id: "c1", type: "p" }, { id: "c2", type: "h1" }, { id: "c3", type: "img" }],
      },
    })

    await expect(ensureDraftIndexed(db, bucket, "draft-v2", "u1")).resolves.toBe("u1")

    expect(insertBind).toHaveBeenCalledWith(
      "draft-v2",
      "u1",
      "V2 Doc",
      expect.any(Number),
      3,
      "",
      "{}",
      null,
      null,
      expect.any(Number),
      2,
    )
  })

  it("returns null when no candidate namespace contains the draft", async () => {
    const { db, run } = makeDb([null, null])
    const { bucket } = makeBucket({})

    await expect(ensureDraftIndexed(db, bucket, "missing", "u1", "u2"))
      .resolves.toBeNull()
    expect(run).not.toHaveBeenCalled()
  })

  it("does not hide database write failures once a valid recovery object is found", async () => {
    const { db, run } = makeDb([null])
    run.mockRejectedValue(new Error("D1 write failed"))
    const { bucket } = makeBucket({
      "drafts/u1/draft-1/draft.json": { title: "Valid", blocks: [] },
    })

    await expect(ensureDraftIndexed(db, bucket, "draft-1", "u1"))
      .rejects.toThrow("D1 write failed")
  })
})

describe("requireDraftAccess", () => {
  function accessDb(owner: string | null) {
    const first = vi.fn().mockResolvedValue(owner === null ? null : { user_id: owner })
    const bind = vi.fn().mockReturnValue({ first })
    const prepare = vi.fn().mockReturnValue({ bind })
    return { db: { prepare } as unknown as D1Database, bind }
  }

  it("returns none when the draft is not indexed", async () => {
    const { db } = accessDb(null)
    await expect(requireDraftAccess(db, "d1", "u1", "read"))
      .resolves.toEqual({ allowed: false, access: "none" })
  })

  it("grants owner access to the primary identity", async () => {
    const { db } = accessDb("u1")
    await expect(requireDraftAccess(db, "d1", "u1", "write"))
      .resolves.toEqual({ allowed: true, access: "owner", ownerId: "u1" })
  })

  it("grants owner access when the draft belongs to the fallback identity", async () => {
    const { db } = accessDb("anon-1")
    await expect(requireDraftAccess(db, "d1", "account-1", "write", "anon-1"))
      .resolves.toEqual({ allowed: true, access: "owner", ownerId: "anon-1" })
  })

  it("does not grant access to an unrelated owner", async () => {
    const { db } = accessDb("other")
    await expect(requireDraftAccess(db, "d1", "u1", "read", "anon-1"))
      .resolves.toEqual({ allowed: false, access: "none", ownerId: "other" })
  })
})
