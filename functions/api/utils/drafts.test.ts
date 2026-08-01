// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { deleteDraftResource, r2Key } from "./drafts"

vi.mock("./permissions", () => ({
  ensureDraftIndexed: vi.fn(),
}))

import * as permissions from "./permissions"

function chainableDb() {
  const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
  const allMock = vi.fn().mockResolvedValue({ results: [] })
  const bindMock = vi.fn().mockReturnValue({ run: runMock, all: allMock })
  const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
  return {
    db: { prepare: prepareMock } as unknown as D1Database,
    runMock, allMock, prepareMock,
  }
}

function makeBucket() {
  return {
    list: vi.fn().mockResolvedValue({ objects: [], cursor: undefined }),
    delete: vi.fn().mockResolvedValue(undefined),
  } as any
}

describe("r2Key", () => {
  it("builds the draft object key", () => {
    expect(r2Key("u1", "d1")).toBe("drafts/u1/d1/draft.json")
  })
})

describe("deleteDraftResource", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("returns not-found when no owner indexed", async () => {
    vi.mocked(permissions.ensureDraftIndexed).mockResolvedValue(null)
    const { db } = chainableDb()
    const bucket = makeBucket()
    const status = await deleteDraftResource(db, bucket, "d1", "u1", "u1")
    expect(status).toBe("not-found")
    expect(bucket.delete).not.toHaveBeenCalled()
  })

  it("returns forbidden for non-owner", async () => {
    vi.mocked(permissions.ensureDraftIndexed).mockResolvedValue("other-user")
    const { db } = chainableDb()
    const status = await deleteDraftResource(db, makeBucket(), "d1", "u1", "u1")
    expect(status).toBe("forbidden")
  })

  it("deletes images (with pagination), the draft object and the DB row", async () => {
    vi.mocked(permissions.ensureDraftIndexed).mockResolvedValue("u1")
    const { db, runMock } = chainableDb()
    const bucket = makeBucket()
    bucket.list
      .mockResolvedValueOnce({ objects: [{ key: "drafts/u1/d1/images/a.png" }, { key: "drafts/u1/d1/images/b.png" }], cursor: "c1" })
      .mockResolvedValueOnce({ objects: [], cursor: undefined })

    const status = await deleteDraftResource(db, bucket, "d1", "u1", "u1")

    expect(status).toBe("ok")
    expect(bucket.list).toHaveBeenCalledTimes(2)
    expect(bucket.delete).toHaveBeenCalled()
    expect(bucket.delete).toHaveBeenCalledWith("drafts/u1/d1/draft.json")
    expect(runMock).toHaveBeenCalled()
  })

  it("allows owner to delete via xUserId header even when mismatch", async () => {
    vi.mocked(permissions.ensureDraftIndexed).mockResolvedValue("u2")
    const { db } = chainableDb()
    const status = await deleteDraftResource(db, makeBucket(), "d1", "u1", "u2")
    expect(status).toBe("ok")
  })
})
