import { describe, it, expect, vi, beforeEach } from "vitest"

const mockFetch = vi.fn()
vi.stubGlobal("fetch", mockFetch)

import {
  listShares,
  addShare,
  updateShare,
  removeShare,
  createLinkShare,
  removeLinkShare,
  resolveShareToken,
  fetchSharedDraftContent,
} from "./sharing"

beforeEach(() => {
  mockFetch.mockReset()
})

function mockResponse(data: unknown, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(data),
  } as Response)
}

describe("listShares", () => {
  it("returns shares on success", async () => {
    mockFetch.mockResolvedValue(mockResponse({ shares: [{ id: "s1", email: "a@b.com" }] }))
    const result = await listShares("draft-1")
    expect(result).toHaveLength(1)
    expect(result[0]).toHaveProperty("id", "s1")
    expect(mockFetch).toHaveBeenCalledWith(expect.stringContaining("/api/drafts/draft-1/shares"), expect.any(Object))
  })

  it("returns empty array on non-ok response", async () => {
    mockFetch.mockResolvedValue(mockResponse({}, 500))
    const result = await listShares("draft-1")
    expect(result).toEqual([])
  })

  it("returns empty array on malformed response", async () => {
    mockFetch.mockResolvedValue(mockResponse({}))
    const result = await listShares("draft-1")
    expect(result).toEqual([])
  })
})

describe("addShare", () => {
  it("returns success on ok response", async () => {
    mockFetch.mockResolvedValue(mockResponse({ success: true, shareId: "s1" }))
    const result = await addShare("draft-1", "a@b.com", "edit")
    expect(result.success).toBe(true)
    expect(result.shareId).toBe("s1")
  })

  it("returns error on non-ok response", async () => {
    mockFetch.mockResolvedValue(mockResponse({ error: "User not found" }, 404))
    const result = await addShare("draft-1", "bad@b.com", "edit")
    expect(result.success).toBe(false)
    expect(result.error).toBe("User not found")
  })

  it("returns default error message when no error in body", async () => {
    mockFetch.mockResolvedValue(mockResponse({}, 400))
    const result = await addShare("draft-1", "x@y.com", "view")
    expect(result.success).toBe(false)
    expect(result.error).toBe("Failed to add share")
  })
})

describe("updateShare", () => {
  it("returns true on success", async () => {
    mockFetch.mockResolvedValue(mockResponse({}, 200))
    const result = await updateShare("draft-1", "share-1", "view")
    expect(result).toBe(true)
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining("/api/drafts/draft-1/shares/share-1"),
      expect.objectContaining({ method: "PATCH" }),
    )
  })

  it("returns false on failure", async () => {
    mockFetch.mockResolvedValue(mockResponse({}, 500))
    const result = await updateShare("draft-1", "share-1", "view")
    expect(result).toBe(false)
  })
})

describe("removeShare", () => {
  it("returns true on success", async () => {
    mockFetch.mockResolvedValue(mockResponse({}, 200))
    const result = await removeShare("draft-1", "share-1")
    expect(result).toBe(true)
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining("/api/drafts/draft-1/shares/share-1"),
      expect.objectContaining({ method: "DELETE" }),
    )
  })

  it("returns false on failure", async () => {
    mockFetch.mockResolvedValue(mockResponse({}, 500))
    const result = await removeShare("draft-1", "share-1")
    expect(result).toBe(false)
  })
})

describe("createLinkShare", () => {
  it("returns success with token", async () => {
    mockFetch.mockResolvedValue(mockResponse({ success: true, token: "abc123" }))
    const result = await createLinkShare("draft-1", "edit")
    expect(result.success).toBe(true)
    expect(result.token).toBe("abc123")
  })

  it("returns error on failure", async () => {
    mockFetch.mockResolvedValue(mockResponse({ error: "Draft not found" }, 404))
    const result = await createLinkShare("draft-1", "view")
    expect(result.success).toBe(false)
    expect(result.error).toBe("Draft not found")
  })

  it("returns default error", async () => {
    mockFetch.mockResolvedValue(mockResponse({}, 400))
    const result = await createLinkShare("draft-1", "view")
    expect(result.success).toBe(false)
    expect(result.error).toBe("Failed to create link")
  })
})

describe("removeLinkShare", () => {
  it("returns true on success", async () => {
    mockFetch.mockResolvedValue(mockResponse({}, 200))
    const result = await removeLinkShare("draft-1")
    expect(result).toBe(true)
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining("/api/drafts/draft-1/links"),
      expect.objectContaining({ method: "DELETE" }),
    )
  })

  it("returns false on failure", async () => {
    mockFetch.mockResolvedValue(mockResponse({}, 500))
    const result = await removeLinkShare("draft-1")
    expect(result).toBe(false)
  })
})

describe("resolveShareToken", () => {
  it("returns share info on success", async () => {
    const data = { draftId: "d-1", permission: "view", owner: { id: "u1", name: "Alice", email: "a@b.com", avatarUrl: null } }
    mockFetch.mockResolvedValue(mockResponse(data))
    const result = await resolveShareToken("token123")
    expect(result).toEqual(data)
  })

  it("returns null on failure", async () => {
    mockFetch.mockResolvedValue(mockResponse({}, 404))
    const result = await resolveShareToken("bad-token")
    expect(result).toBeNull()
  })
})

describe("fetchSharedDraftContent", () => {
  it("returns content on success", async () => {
    mockFetch.mockResolvedValue(mockResponse({ blocks: [] }))
    const result = await fetchSharedDraftContent("token123")
    expect(result).toEqual({ blocks: [] })
  })

  it("returns null on failure", async () => {
    mockFetch.mockResolvedValue(mockResponse({}, 403))
    const result = await fetchSharedDraftContent("bad-token")
    expect(result).toBeNull()
  })
})
