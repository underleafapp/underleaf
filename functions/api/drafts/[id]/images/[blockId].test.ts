// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestGet, onRequestPut, onRequestOptions } from "./[blockId]"

vi.mock("../../../utils/auth", () => ({
  getSessionUser: vi.fn(),
}))

vi.mock("../../../utils/cors", () => ({
  getCorsHeaders: vi.fn(() => ({ "Access-Control-Allow-Origin": "*" })),
  json: vi.fn((data: unknown, status = 200, headers?: Record<string, string>) => {
    return new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json", ...headers },
    })
  }),
}))

vi.mock("../../../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

import * as auth from "../../../utils/auth"
import * as rateLimit from "../../../utils/rate-limit"

function mockLogger() {
  return { info: vi.fn(), error: vi.fn(), warn: vi.fn() }
}

function makeContext(overrides: Record<string, unknown> = {}) {
  const logger = mockLogger()
  const defaultEnv: Record<string, unknown> = {
    DB: { prepare: vi.fn() } as unknown as D1Database,
    AGENT_SESSIONS: {} as KVNamespace,
    RELEASES_BUCKET: { get: vi.fn(), put: vi.fn(), delete: vi.fn(), list: vi.fn() } as unknown as R2Bucket,
  }
  const mergedEnv = overrides.env
    ? { ...defaultEnv, ...(overrides.env as Record<string, unknown>) }
    : defaultEnv
  const { env: _env, ...restOverrides } = overrides
  return {
    request: new Request("https://example.com/api/drafts/d1/images/b1"),
    env: mergedEnv,
    data: { logger },
    params: { id: "d1", blockId: "b1" },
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
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u1", email: "t@t.com", name: "T", plan: "free", avatar_url: null, dodo_customer_id: null, created_at: Date.now(), updated_at: Date.now() },
      session: { id: "sess_1" },
    } as any)
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const response = await onRequestGet(makeContext())
    expect(response.status).toBe(429)
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestGet(makeContext())
    expect(response.status).toBe(401)
  })

  it("returns 400 when missing draft id or block id", async () => {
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
      httpMetadata: { contentType: "image/png", contentDisposition: 'inline; filename="img.png"' },
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    expect(response.headers.get("Content-Type")).toBe("image/png")
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable")
    expect(response.headers.get("x-filename")).toBe("img.png")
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

  it("returns 400 when missing draft id or block id", async () => {
    const response = await onRequestPut(makeContext({ params: {} }))
    expect(response.status).toBe(400)
  })

  it("uploads an image to R2", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/drafts/d1/images/b1", {
        method: "PUT",
        headers: { "Content-Type": "image/png", "x-filename": "photo.png" },
        body: new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }),
      }),
    })
    ctx.env.RELEASES_BUCKET.put.mockResolvedValue({} as any)
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.success).toBe(true)
    expect(ctx.env.RELEASES_BUCKET.put).toHaveBeenCalledOnce()
  })

  it("uploads with default content type and filename when headers missing", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/drafts/d1/images/b1", {
        method: "PUT",
        body: new Blob([new Uint8Array([1, 2, 3])]),
      }),
    })
    ctx.env.RELEASES_BUCKET.put.mockResolvedValue({} as any)
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(200)
  })

  it("returns 500 on error", async () => {
    const ctx = makeContext()
    ctx.env.RELEASES_BUCKET.put.mockRejectedValue(new Error("R2 error"))
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(500)
  })
})
