import { describe, it, expect, beforeAll, afterEach, afterAll } from "vitest"
import { setupServer } from "msw/node"
import { handlers, testDb } from "@/test/msw-handlers"
import { acquireLock, releaseLock, fetchLocks } from "@/lib/locks"
import { listComments, createComment, updateComment, deleteComment } from "@/lib/comments"
import { listShares, addShare, updateShare, removeShare, createLinkShare, resolveShareToken } from "@/lib/sharing"

const server = setupServer(...handlers)

beforeAll(() => server.listen({ onUnhandledRequest: "bypass" }))
afterEach(() => { server.resetHandlers(); testDb.reset() })
afterAll(() => server.close())

describe("Flow 6: Sharing + Permissions", () => {
  it("lists shares for a draft", async () => {
    testDb.shares.set("share-1", { draftId: "draft-1", email: "a@test.com", permission: "edit" })
    testDb.shares.set("share-2", { draftId: "draft-1", email: "b@test.com", permission: "view" })

    const shares = await listShares("draft-1")
    expect(shares).toHaveLength(2)
  })

  it("adds a share", async () => {
    const result = await addShare("draft-1", "user@test.com", "edit")
    expect(result.success).toBe(true)
    expect(result.shareId).toBeTruthy()
  })

  it("addShare fails for invalid data", async () => {
    const result = await addShare("draft-1", "", "")
    expect(result.error).toBeTruthy()
  })

  it("updates share permission", async () => {
    testDb.shares.set("share-1", { draftId: "draft-1", email: "u@test.com", permission: "view" })
    const ok = await updateShare("draft-1", "share-1", "edit")
    expect(ok).toBe(true)
  })

  it("removes a share", async () => {
    testDb.shares.set("share-1", { draftId: "draft-1", email: "u@test.com", permission: "view" })
    const ok = await removeShare("draft-1", "share-1")
    expect(ok).toBe(true)
  })

  it("creates a link share", async () => {
    const result = await createLinkShare("draft-1", "view")
    expect(result.success).toBe(true)
    expect(result.token).toBeTruthy()
  })

  it("resolves an invalid share token returns null", async () => {
    const result = await resolveShareToken("invalid-token")
    expect(result).toBeNull()
  })
})

describe("Flow 7: Concurrent Editing + Locks", () => {
  it("acquires a lock on a block", async () => {
    testDb.currentUserId = "user-a"
    const result = await acquireLock("draft-1", "block-1")
    expect(result.success).toBe(true)
  })

  it("blocks concurrent lock acquisition", async () => {
    testDb.currentUserId = "user-a"
    await acquireLock("draft-1", "block-1")

    testDb.currentUserId = "user-b"
    const result = await acquireLock("draft-1", "block-1")
    expect(result.success).toBe(false)
    expect(result.lockedBy).toBeDefined()
    expect(result.lockedBy!.email).toBe("test@test.com")
  })

  it("releases a lock", async () => {
    testDb.currentUserId = "user-a"
    await acquireLock("draft-1", "block-1")

    const released = await releaseLock("draft-1", "block-1")
    expect(released).toBe(true)

    testDb.currentUserId = "user-b"
    const reAcquire = await acquireLock("draft-1", "block-1")
    expect(reAcquire.success).toBe(true)
  })

  it("fetches all locks for a draft", async () => {
    testDb.currentUserId = "user-a"
    await acquireLock("draft-1", "block-1")
    await acquireLock("draft-1", "block-2")

    const locks = await fetchLocks("draft-1")
    expect(locks).toHaveLength(2)
  })

  it("fetchLocks returns empty array for unlocked draft", async () => {
    const locks = await fetchLocks("draft-1")
    expect(locks).toEqual([])
  })

  it("acquireLock returns error status on network failure", async () => {
    const { http, HttpResponse } = await import("msw")
    server.use(
      http.post("/api/drafts/:draftId/blocks/:blockId/lock", () => {
        return new HttpResponse(null, { status: 500 })
      }),
    )
    const result = await acquireLock("draft-1", "block-1")
    expect(result.success).toBe(false)
  })
})

describe("Flow 13: Comments System", () => {
  it("creates a comment on a block", async () => {
    const comment = await createComment("draft-1", { blockId: "block-1", content: "Nice paragraph!" })
    expect(comment).not.toBeNull()
    expect(comment!.content).toBe("Nice paragraph!")
    expect(comment!.blockId).toBe("block-1")
  })

  it("lists comments for a draft", async () => {
    await createComment("draft-1", { blockId: "b1", content: "Comment 1" })
    await createComment("draft-1", { blockId: "b2", content: "Comment 2" })

    const comments = await listComments("draft-1")
    expect(comments).toHaveLength(2)
  })

  it("updates a comment", async () => {
    const created = await createComment("draft-1", { blockId: "b1", content: "Original" })
    const ok = await updateComment("draft-1", created!.id, "Updated")
    expect(ok).toBe(true)
  })

  it("deletes a comment", async () => {
    const created = await createComment("draft-1", { blockId: "b1", content: "Delete me" })
    const ok = await deleteComment("draft-1", created!.id)
    expect(ok).toBe(true)

    const comments = await listComments("draft-1")
    expect(comments).toHaveLength(0)
  })

  it("deleteComment returns false for non-existent comment", async () => {
    const ok = await deleteComment("draft-1", "non-existent")
    expect(ok).toBe(false)
  })

  it("listComments returns empty for draft with no comments", async () => {
    const comments = await listComments("draft-nocomments")
    expect(comments).toEqual([])
  })
})
