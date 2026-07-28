// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestGet, onRequestPut, onRequestOptions } from "./[attachmentId]"

vi.mock("../utils/auth", () => ({
  getSessionUser: vi.fn(),
}))

vi.mock("../utils/cors", () => ({
  getCorsHeaders: vi.fn(() => ({ "Access-Control-Allow-Origin": "*" })),
  json: vi.fn((data: unknown, status = 200, headers?: Record<string, string>) => {
    return new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json", ...headers },
    })
  }),
}))

vi.mock("../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

import * as auth from "../utils/auth"
import * as rateLimit from "../utils/rate-limit"

function mockLogger() {
  return { info: vi.fn(), error: vi.fn(), warn: vi.fn() }
}

function makeContext(overrides: Record<string, unknown> = {}) {
  const logger = mockLogger()
  const defaultEnv: Record<string, unknown> = {
    DB: { prepare: vi.fn() } as unknown as D1Database,
    RELEASES_BUCKET: { get: vi.fn(), put: vi.fn(), delete: vi.fn(), list: vi.fn() } as unknown as R2Bucket,
  }
  const mergedEnv = overrides.env
    ? { ...defaultEnv, ...(overrides.env as Record<string, unknown>) }
    : defaultEnv
  const { env: _env, ...restOverrides } = overrides
  return {
    request: new Request("https://example.com/api/chat-images/att_1"),
    env: mergedEnv,
    data: { logger },
    params: { attachmentId: "att_1" },
    waitUntil: vi.fn(),
    ...restOverrides,
  } as any
}

describe("onRequestOptions", () => {
  it("returns 200 with CORS headers", async () => {
    const response = await onRequestOptions(makeContext())
    expect(response.status).toBe(200)
  })
})

describe("onRequestGet", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("returns 400 when attachment id is missing", async () => {
    const response = await onRequestGet(makeContext({ params: {} }))
    expect(response.status).toBe(400)
  })

  it("returns 404 when image not found", async () => {
    const ctx = makeContext()
    ctx.env.RELEASES_BUCKET.get.mockResolvedValue(null)
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(404)
  })

  it("returns image data when found", async () => {
    const ctx = makeContext()
    ctx.env.RELEASES_BUCKET.get.mockResolvedValue({
      body: new ReadableStream({ start(c) { c.enqueue(new Uint8Array([1, 2, 3])); c.close() } }),
      httpMetadata: { contentType: "image/jpeg" },
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    expect(response.headers.get("Content-Type")).toBe("image/jpeg")
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable")
  })

  it("returns 500 on error", async () => {
    const ctx = makeContext()
    ctx.env.RELEASES_BUCKET.get.mockRejectedValue(new Error("R2 error"))
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(500)
  })
})

describe("onRequestPut", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u1", email: "t@t.com", name: "T", plan: "free", avatar_url: null, dodo_customer_id: null, created_at: Date.now(), updated_at: Date.now() },
      session: { id: "sess_1" },
    } as any)
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const response = await onRequestPut(makeContext())
    expect(response.status).toBe(429)
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestPut(makeContext())
    expect(response.status).toBe(401)
  })

  it("returns 400 when attachment id is missing", async () => {
    const response = await onRequestPut(makeContext({ params: {} }))
    expect(response.status).toBe(400)
  })

  it("returns 400 when content-type is not image", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/chat-images/att_1", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: new Blob([JSON.stringify({})], { type: "application/json" }),
      }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(400)
    const body = await response.json()
    expect(body.error).toContain("Content-Type must be an image")
  })

  it("returns 413 when file exceeds max size", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/chat-images/att_1", {
        method: "PUT",
        headers: { "Content-Type": "image/png" },
        body: new Blob([new Uint8Array(21 * 1024 * 1024)], { type: "image/png" }),
      }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(413)
  })

  it("uploads chat image to R2", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/chat-images/att_1", {
        method: "PUT",
        headers: { "Content-Type": "image/png" },
        body: new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }),
      }),
    })
    ctx.env.RELEASES_BUCKET.put.mockResolvedValue({} as any)
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.url).toBe("/api/chat-images/att_1")
    expect(ctx.env.RELEASES_BUCKET.put).toHaveBeenCalledOnce()
  })

  it("returns 500 on error", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/chat-images/att_1", {
        method: "PUT",
        headers: { "Content-Type": "image/png" },
        body: new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }),
      }),
    })
    ctx.env.RELEASES_BUCKET.put.mockRejectedValue(new Error("R2 error"))
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(500)
  })
})
