import { describe, it, expect, vi, beforeEach } from "vitest"
import { listComments, createComment, updateComment, deleteComment, deleteCommentsForBlock, resolveComment } from "./comments"
import type { DraftComment } from "@/types/comment"

vi.mock("@/lib/utils", () => ({
  getUserId: () => "test-user-id",
}))

function mockFetchOnce(status: number, body: unknown, ok?: boolean) {
  globalThis.fetch = vi.fn().mockResolvedValue({
    ok: ok !== undefined ? ok : (status >= 200 && status < 300),
    status,
    json: () => Promise.resolve(body),
  } as Response)
}

function makeComment(overrides: Partial<DraftComment> = {}): DraftComment {
  return {
    id: "c1",
    draftId: "draft-1",
    blockId: "b1",
    parentId: null,
    author: { id: "u1", name: "Alice", email: "a@t.com", avatarUrl: null },
    content: "Hello",
    resolvedAt: null,
    resolvedBy: null,
    createdAt: 100,
    updatedAt: 100,
    ...overrides,
  }
}

describe("comments", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe("listComments", () => {
    it("returns comments on success", async () => {
      const comments = [makeComment()]
      mockFetchOnce(200, { comments })
      const result = await listComments("draft-1")
      expect(result).toEqual(comments)
    })

    it("filters by blockId", async () => {
      mockFetchOnce(200, { comments: [makeComment()] })
      await listComments("draft-1", "b1")
      const url = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0][0] as string
      expect(url).toContain("block_id=b1")
    })

    it("filters by since timestamp", async () => {
      mockFetchOnce(200, { comments: [makeComment()] })
      await listComments("draft-1", undefined, 500)
      const url = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0][0] as string
      expect(url).toContain("since=500")
    })

    it("filters by both blockId and since", async () => {
      mockFetchOnce(200, { comments: [makeComment()] })
      await listComments("draft-1", "b2", 1000)
      const url = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0][0] as string
      expect(url).toContain("block_id=b2")
      expect(url).toContain("since=1000")
    })

    it("returns empty array when no comments", async () => {
      mockFetchOnce(200, { comments: [] })
      const result = await listComments("draft-1")
      expect(result).toEqual([])
    })

    it("returns empty array on error", async () => {
      mockFetchOnce(500, {}, false)
      const result = await listComments("draft-1")
      expect(result).toEqual([])
    })

    it("returns empty array when response is malformed", async () => {
      mockFetchOnce(200, {})
      const result = await listComments("draft-1")
      expect(result).toEqual([])
    })
  })

  describe("createComment", () => {
    it("returns created comment on success", async () => {
      const comment = makeComment()
      mockFetchOnce(200, { comment })
      const result = await createComment("draft-1", { content: "Hello", blockId: "b1" })
      expect(result).toEqual(comment)
    })

    it("creates top-level comment without blockId", async () => {
      const comment = makeComment({ blockId: null })
      mockFetchOnce(200, { comment })
      const result = await createComment("draft-1", { content: "Top level" })
      expect(result).toEqual(comment)
    })

    it("creates reply with parentId", async () => {
      const comment = makeComment({ parentId: "c0" })
      mockFetchOnce(200, { comment })
      const result = await createComment("draft-1", { content: "Reply", parentId: "c0" })
      expect(result).toEqual(comment)
    })

    it("returns null on error", async () => {
      mockFetchOnce(500, {}, false)
      const result = await createComment("draft-1", { content: "Hello" })
      expect(result).toBeNull()
    })

    it("sends POST with correct body", async () => {
      mockFetchOnce(200, { comment: makeComment() })
      await createComment("draft-1", { content: "Hi", blockId: "b1", parentId: "c0" })
      const callUrl = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0][0] as string
      const callBody = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0][1] as { body: string }
      expect(callUrl).toContain("/api/drafts/draft-1/comments")
      expect(JSON.parse(callBody.body)).toEqual({ blockId: "b1", parentId: "c0", content: "Hi" })
    })
  })

  describe("updateComment", () => {
    it("returns true on success", async () => {
      mockFetchOnce(200, {})
      const result = await updateComment("draft-1", "c1", "Updated content")
      expect(result).toBe(true)
    })

    it("returns false on error", async () => {
      mockFetchOnce(500, {}, false)
      const result = await updateComment("draft-1", "c1", "Updated")
      expect(result).toBe(false)
    })

    it("sends PATCH with content in body", async () => {
      mockFetchOnce(200, {})
      await updateComment("draft-1", "c1", "New text")
      expect(globalThis.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/api/drafts/draft-1/comments/c1"),
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ content: "New text" }),
        }),
      )
    })
  })

  describe("deleteComment", () => {
    it("returns true on success", async () => {
      mockFetchOnce(200, {})
      const result = await deleteComment("draft-1", "c1")
      expect(result).toBe(true)
    })

    it("returns false on error", async () => {
      mockFetchOnce(404, {}, false)
      const result = await deleteComment("draft-1", "c1")
      expect(result).toBe(false)
    })

    it("sends DELETE request", async () => {
      mockFetchOnce(200, {})
      await deleteComment("draft-1", "c1")
      expect(globalThis.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/api/drafts/draft-1/comments/c1"),
        expect.objectContaining({ method: "DELETE" }),
      )
    })
  })

  describe("deleteCommentsForBlock", () => {
    it("returns true on success", async () => {
      mockFetchOnce(200, {})
      const result = await deleteCommentsForBlock("draft-1", "b1")
      expect(result).toBe(true)
    })

    it("returns false on error", async () => {
      mockFetchOnce(500, {}, false)
      const result = await deleteCommentsForBlock("draft-1", "b1")
      expect(result).toBe(false)
    })

    it("sends DELETE to by-block endpoint", async () => {
      mockFetchOnce(200, {})
      await deleteCommentsForBlock("draft-1", "b1")
      expect(globalThis.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/api/drafts/draft-1/comments/by-block/b1"),
        expect.objectContaining({ method: "DELETE" }),
      )
    })
  })

  describe("resolveComment", () => {
    it("returns true when resolving", async () => {
      mockFetchOnce(200, {})
      const result = await resolveComment("draft-1", "c1", true)
      expect(result).toBe(true)
    })

    it("returns true when unresolving", async () => {
      mockFetchOnce(200, {})
      const result = await resolveComment("draft-1", "c1", false)
      expect(result).toBe(true)
    })

    it("returns false on error", async () => {
      mockFetchOnce(500, {}, false)
      const result = await resolveComment("draft-1", "c1", true)
      expect(result).toBe(false)
    })

    it("sends PATCH with resolve field", async () => {
      mockFetchOnce(200, {})
      await resolveComment("draft-1", "c1", true)
      expect(globalThis.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/api/drafts/draft-1/comments/c1"),
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ resolve: true }),
        }),
      )
    })
  })
})
