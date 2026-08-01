// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestPut, onRequestGet } from "./[key]"

vi.mock("../utils/auth", () => ({
  getSessionUser: vi.fn(),
}))

vi.mock("../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

import * as auth from "../utils/auth"
import * as rateLimit from "../utils/rate-limit"

function mockBucket() {
  const putMock = vi.fn().mockResolvedValue(undefined)
  const getMock = vi.fn()
  return {
    put: putMock,
    get: getMock,
  } as unknown as R2Bucket
}

function makeContext(overrides: Record<string, unknown> = {}) {
  return {
    request: new Request("https://example.com/api/uploads/test-key"),
    env: {
      DB: {} as D1Database,
      RELEASES_BUCKET: mockBucket(),
    },
    data: { logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } },
    params: { key: "test-key" },
    waitUntil: vi.fn(),
    ...overrides,
  } as any
}

describe("PUT /api/uploads/:key", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  })

  it("requires authentication", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const ctx = makeContext({
      request: new Request("https://example.com/api/uploads/test-key", {
        method: "PUT",
        headers: {},
      }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(401)
  })

  it("requires x-upload-type header", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const ctx = makeContext({
      request: new Request("https://example.com/api/uploads/test-key", {
        method: "PUT",
        headers: { "x-user-id": "u1", "Content-Type": "image/png" },
        body: new Blob(["fake"]),
      }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(400)
    const data = await response.json() as Record<string, unknown>
    expect(data.error).toContain("Invalid upload type")
  })

  it("validates content type is image", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const ctx = makeContext({
      request: new Request("https://example.com/api/uploads/test-key", {
        method: "PUT",
        headers: { "x-user-id": "u1", "Content-Type": "text/plain", "x-upload-type": "draft-image" },
        body: new Blob(["fake"]),
      }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(400)
  })

  it("rejects HEIC content type with 415", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const ctx = makeContext({
      request: new Request("https://example.com/api/uploads/test-key", {
        method: "PUT",
        headers: { "x-user-id": "u1", "Content-Type": "image/heic", "x-upload-type": "draft-image", "x-draft-id": "draft-1" },
        body: new Blob(["fake-heic"]),
      }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(415)
  })

  it("rejects HEIF content type with 415", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const ctx = makeContext({
      request: new Request("https://example.com/api/uploads/test-key", {
        method: "PUT",
        headers: { "x-user-id": "u1", "Content-Type": "image/heif-sequence", "x-upload-type": "chat-image" },
        body: new Blob(["fake-heif"]),
      }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(415)
  })

  it("requires x-draft-id header for draft-image type", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const ctx = makeContext({
      request: new Request("https://example.com/api/uploads/test-key", {
        method: "PUT",
        headers: { "x-user-id": "u1", "Content-Type": "image/png", "x-upload-type": "draft-image" },
        body: new Blob(["fake"]),
      }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(400)
    const data = await response.json() as Record<string, unknown>
    expect(data.error).toContain("x-draft-id")
  })

  it("accepts valid image upload", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const ctx = makeContext({
      request: new Request("https://example.com/api/uploads/test-key", {
        method: "PUT",
        headers: { "x-user-id": "u1", "Content-Type": "image/png", "x-upload-type": "draft-image", "x-draft-id": "draft-1" },
        body: new Blob(["fake-image-data"]),
      }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(200)
    const data = await response.json() as Record<string, unknown>
    expect(data.success).toBe(true)
    expect(data.url).toContain("/api/uploads/test-key")
  })

  it("rejects files over 20MB via Content-Length", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const ctx = makeContext({
      request: new Request("https://example.com/api/uploads/test-key", {
        method: "PUT",
        headers: {
          "x-user-id": "u1", "Content-Type": "image/png", "x-upload-type": "draft-image", "x-draft-id": "draft-1",
          "Content-Length": String(21 * 1024 * 1024),
        },
        body: new Blob(["x".repeat(21 * 1024 * 1024)]),
      }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(413)
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const ctx = makeContext({
      request: new Request("https://example.com/api/uploads/test-key", {
        method: "PUT",
        headers: { "x-user-id": "u1", "Content-Type": "image/png", "x-upload-type": "draft-image", "x-draft-id": "draft-1" },
        body: new Blob(["fake"]),
      }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(429)
  })

  it("returns 500 on bucket put failure with error log", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const logger = { error: vi.fn(), info: vi.fn(), warn: vi.fn() }
    const bucket = mockBucket()
    bucket.put = vi.fn().mockRejectedValue(new Error("R2 write failure"))
    const ctx = makeContext({
      env: { DB: {} as D1Database, RELEASES_BUCKET: bucket },
      data: { logger },
      request: new Request("https://example.com/api/uploads/test-key", {
        method: "PUT",
        headers: { "x-user-id": "u1", "Content-Type": "image/png", "x-upload-type": "draft-image", "x-draft-id": "draft-1" },
        body: new Blob(["fake"]),
      }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(500)
    expect(logger.error).toHaveBeenCalled()
  })
})

describe("GET /api/uploads/:key", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  })

  it("requires type query param", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/uploads/test-key"),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(400)
  })

  it("returns 404 for non-existent upload", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/uploads/test-key?type=draft-image&uid=u1&draftId=d-1"),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(404)
  })

  it("returns image for existing upload", async () => {
    const bucket = mockBucket()
    bucket.get = vi.fn().mockResolvedValue({
      body: new Blob(["image-data"]),
      httpMetadata: { contentType: "image/png", contentDisposition: 'inline; filename="photo.png"' },
    })
    const ctx = makeContext({
      env: { DB: {} as D1Database, RELEASES_BUCKET: bucket },
      request: new Request("https://example.com/api/uploads/test-key?type=draft-image&uid=u1&draftId=d-1"),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    expect(response.headers.get("Content-Type")).toBe("image/png")
    expect(response.headers.get("x-filename")).toBe("photo.png")
  })

  it("requires uid query param for draft-image type", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/uploads/test-key?type=draft-image&draftId=d-1"),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(400)
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const ctx = makeContext({
      request: new Request("https://example.com/api/uploads/test-key?type=draft-image&uid=u1&draftId=d-1"),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(429)
  })

  it("returns 500 on R2 get failure", async () => {
    const logger = { error: vi.fn(), info: vi.fn(), warn: vi.fn() }
    const bucket = mockBucket()
    bucket.get = vi.fn().mockRejectedValue(new Error("R2 read failure"))
    const ctx = makeContext({
      env: { DB: {} as D1Database, RELEASES_BUCKET: bucket },
      data: { logger },
      request: new Request("https://example.com/api/uploads/test-key?type=draft-image&uid=u1&draftId=d-1"),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(500)
    expect(logger.error).toHaveBeenCalled()
  })
})
