// @vitest-environment node
import { describe, it, expect, vi } from "vitest"
import { ensureDraftIndexed, requireDraftAccess } from "./permissions"

function chainableDb() {
  const firstMock = vi.fn().mockResolvedValue(null)
  const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
  const allMock = vi.fn().mockResolvedValue({ results: [] })
  const bindMock = vi.fn().mockReturnValue({ first: firstMock, run: runMock, all: allMock })
  const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
  return {
    db: { prepare: prepareMock } as unknown as D1Database,
    firstMock, runMock, bindMock, prepareMock,
  }
}

function mockBucket() {
  const getMock = vi.fn()
  return {
    get: getMock,
  } as unknown as R2Bucket
}

describe("ensureDraftIndexed", () => {
  it("returns existing user_id when draft exists in DB", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue({ user_id: "existing-user" })
    const bucket = mockBucket()

    const result = await ensureDraftIndexed(db, bucket, "draft-1", "user-1", "user-2")
    expect(result).toBe("existing-user")
    expect(bucket.get).not.toHaveBeenCalled()
  })

  it("indexes draft from R2 when not in DB", async () => {
    const { db, firstMock, runMock } = chainableDb()
    firstMock.mockResolvedValue(null)
    const bucket = mockBucket()
    bucket.get.mockResolvedValue({
      json: () => Promise.resolve({ title: "Imported", blocks: [{ id: "b1" }], selectedId: "b1", pdfOptions: {}, template: "blank" }),
    } as any)

    const result = await ensureDraftIndexed(db, bucket, "draft-1", "user-1")
    expect(result).toBe("user-1")
    expect(bucket.get).toHaveBeenCalledWith("drafts/user-1/draft-1/draft.json")
    expect(runMock).toHaveBeenCalled()
  })

  it("returns null when no user IDs match", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue(null)
    const bucket = mockBucket()
    bucket.get.mockResolvedValue(null)

    const result = await ensureDraftIndexed(db, bucket, "draft-1", "user-1")
    expect(result).toBeNull()
  })

  it("skips empty user IDs", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue(null)
    const bucket = mockBucket()
    bucket.get.mockResolvedValue(null)

    const result = await ensureDraftIndexed(db, bucket, "draft-1", "", "user-2")
    expect(result).toBeNull()
    expect(bucket.get).toHaveBeenCalledWith("drafts/user-2/draft-1/draft.json")
  })
})

describe("requireDraftAccess", () => {
  it("returns owner access when user is the owner", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue({ user_id: "user-1" })

    const result = await requireDraftAccess(db, "draft-1", "user-1", "edit")
    expect(result.allowed).toBe(true)
    expect(result.access).toBe("owner")
    expect(result.ownerId).toBe("user-1")
  })

  it("returns none when draft does not exist", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue(null)

    const result = await requireDraftAccess(db, "non-existent", "user-1", "view")
    expect(result.allowed).toBe(false)
    expect(result.access).toBe("none")
  })

  it("checks share permissions when user is not owner", async () => {
    const { db, firstMock, prepareMock, bindMock } = chainableDb()
    firstMock.mockResolvedValueOnce({ user_id: "owner-id" })

    const shareFirstMock = vi.fn().mockResolvedValue({ permission: "edit" })
    const shareBindMock = vi.fn().mockReturnValue({ first: shareFirstMock })
    prepareMock.mockReturnValueOnce({ bind: bindMock })
    prepareMock.mockReturnValueOnce({ bind: shareBindMock })

    const result = await requireDraftAccess(db, "draft-1", "viewer-id", "view")
    expect(result.allowed).toBe(true)
    expect(result.access).toBe("edit")
    expect(result.ownerId).toBe("owner-id")
  })

  it("denies access when permission is insufficient", async () => {
    const { db, firstMock, prepareMock } = chainableDb()
    firstMock.mockResolvedValueOnce({ user_id: "owner-id" })

    const shareFirstMock = vi.fn().mockResolvedValue({ permission: "view" })
    const shareBindMock = vi.fn().mockReturnValue({ first: shareFirstMock })
    prepareMock.mockReturnValueOnce({ bind: vi.fn().mockReturnValue({ first: firstMock }) })
    prepareMock.mockReturnValueOnce({ bind: shareBindMock })

    const result = await requireDraftAccess(db, "draft-1", "viewer-id", "edit")
    expect(result.allowed).toBe(false)
    expect(result.access).toBe("view")
    expect(result.ownerId).toBe("owner-id")
  })

  it("returns none when no share found", async () => {
    const { db, firstMock, prepareMock } = chainableDb()
    firstMock.mockResolvedValueOnce({ user_id: "owner-id" })

    const shareFirstMock = vi.fn().mockResolvedValue(null)
    const shareBindMock = vi.fn().mockReturnValue({ first: shareFirstMock })
    prepareMock.mockReturnValueOnce({ bind: vi.fn().mockReturnValue({ first: firstMock }) })
    prepareMock.mockReturnValueOnce({ bind: shareBindMock })

    const result = await requireDraftAccess(db, "draft-1", "stranger", "view")
    expect(result.allowed).toBe(false)
    expect(result.access).toBe("none")
    expect(result.ownerId).toBe("owner-id")
  })

  it("checks fallback userId when primary has no access", async () => {
    const { db, firstMock, prepareMock } = chainableDb()
    firstMock.mockResolvedValueOnce({ user_id: "owner-id" })

    const shareFirstMock = vi.fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ permission: "comment" })
    const shareBindMock = vi.fn().mockReturnValue({ first: shareFirstMock })
    prepareMock.mockReturnValueOnce({ bind: vi.fn().mockReturnValue({ first: firstMock }) })
    prepareMock.mockReturnValue({ bind: shareBindMock })

    const result = await requireDraftAccess(db, "draft-1", "primary", "comment", "fallback")
    expect(result.allowed).toBe(true)
    expect(result.access).toBe("comment")
  })
})
