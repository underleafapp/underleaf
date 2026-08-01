// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestPatch, onRequestOptions } from "./blocks"

vi.mock("../../utils/auth", () => ({
  getSessionUser: vi.fn(),
}))

vi.mock("../../utils/cors", () => ({
  getCorsHeaders: vi.fn(() => ({ "Access-Control-Allow-Origin": "*" })),
  json: vi.fn((data: unknown, status = 200, headers?: Record<string, string>) => {
    return new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json", ...headers },
    })
  }),
}))

vi.mock("../../utils/permissions", () => ({
  ensureDraftIndexed: vi.fn(),
  requireDraftAccess: vi.fn(),
}))

vi.mock("../../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

import * as auth from "../../utils/auth"
import * as permissions from "../../utils/permissions"
import * as rateLimit from "../../utils/rate-limit"

function mockLogger() {
  return { info: vi.fn(), error: vi.fn(), warn: vi.fn() }
}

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

function makeContext(overrides: Record<string, unknown> = {}) {
  const logger = mockLogger()
  const { db } = chainableDb()
  const defaultEnv: Record<string, unknown> = {
    DB: db,
    AGENT_SESSIONS: {} as KVNamespace,
    RELEASES_BUCKET: { get: vi.fn(), put: vi.fn(), delete: vi.fn(), list: vi.fn() } as unknown as R2Bucket,
  }
  const mergedEnv = overrides.env
    ? { ...defaultEnv, ...(overrides.env as Record<string, unknown>) }
    : defaultEnv
  const { env: _env, ...restOverrides } = overrides
  return {
    request: new Request("https://example.com/api/drafts/draft_1/blocks", { method: "PATCH" }),
    env: mergedEnv,
    data: { logger },
    params: { id: "draft_1" },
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

describe("onRequestPatch", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u1", email: "t@t.com", name: "T", plan: "free", avatar_url: null, dodo_customer_id: null, created_at: Date.now(), updated_at: Date.now() },
      session: { id: "sess_1" },
    } as any)
    vi.mocked(permissions.ensureDraftIndexed).mockResolvedValue("u1")
    vi.mocked(permissions.requireDraftAccess).mockResolvedValue({ allowed: true, access: "owner", ownerId: "u1" })
  })

  function makePatchRequest(patches: Array<{ blockId: string; data: Record<string, unknown> }>, extra: Record<string, unknown> = {}) {
    return new Request("https://example.com/api/drafts/draft_1/blocks", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patches, ...extra }),
    })
  }

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const response = await onRequestPatch(makeContext())
    expect(response.status).toBe(429)
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestPatch(makeContext())
    expect(response.status).toBe(401)
  })

  it("returns 400 when no patches provided", async () => {
    const response = await onRequestPatch(makeContext({ request: makePatchRequest([]) }))
    expect(response.status).toBe(400)
  })

  it("returns 409 on version conflict", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue({ version: 2, user_id: "u1" })
    const ctx = makeContext({
      env: { DB: db },
      request: makePatchRequest([{ blockId: "b1", data: { heading: "New" } }], { clientVersion: 1 }),
    })
    ctx.env.RELEASES_BUCKET.get.mockResolvedValue({
      json: vi.fn().mockResolvedValue({ title: "T", blocks: [], selectedId: null }),
    })
    ctx.env.RELEASES_BUCKET.put.mockResolvedValue({} as any)
    const response = await onRequestPatch(ctx)
    expect(response.status).toBe(409)
  })

  it("returns 404 when draft not found in R2", async () => {
    const { db } = chainableDb()
    const ctx = makeContext({
      env: { DB: db },
      request: makePatchRequest([{ blockId: "b1", data: {} }]),
    })
    ctx.env.RELEASES_BUCKET.get.mockResolvedValue(null)
    const response = await onRequestPatch(ctx)
    expect(response.status).toBe(404)
  })

  it("merges patches into existing blocks", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue({ version: 2 })
    const ctx = makeContext({
      env: { DB: db },
      request: makePatchRequest([{ blockId: "b1", data: { content: "Updated content" } }]),
    })
    ctx.env.RELEASES_BUCKET.get.mockResolvedValue({
      json: vi.fn().mockResolvedValue({
        title: "Test",
        blocks: [
          { id: "b1", type: "section", data: { heading: "Original", content: "Original content" } },
          { id: "b2", type: "section", data: { heading: "Other", content: "Other content" } },
        ],
        selectedId: "b1",
      }),
    })
    ctx.env.RELEASES_BUCKET.put.mockResolvedValue({} as any)
    const response = await onRequestPatch(ctx)
    expect(response.status).toBe(200)
    const putBody = JSON.parse(ctx.env.RELEASES_BUCKET.put.mock.calls[0][1])
    expect(putBody.blocks[0].data.content).toBe("Updated content")
    expect(putBody.blocks[0].data.heading).toBe("Original")
    expect(putBody.blocks[1].data.content).toBe("Other content")
  })

  it("handles patch for non-existent blockId (no-op)", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue({ version: 2 })
    const ctx = makeContext({
      env: { DB: db },
      request: makePatchRequest([{ blockId: "nonexistent", data: { content: "X" } }]),
    })
    ctx.env.RELEASES_BUCKET.get.mockResolvedValue({
      json: vi.fn().mockResolvedValue({
        title: "Test",
        blocks: [{ id: "b1", type: "section", data: { heading: "H", content: "C" } }],
      }),
    })
    ctx.env.RELEASES_BUCKET.put.mockResolvedValue({} as any)
    const response = await onRequestPatch(ctx)
    expect(response.status).toBe(200)
  })

  it("preserves selectedId from body when provided", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue({ version: 2 })
    const ctx = makeContext({
      env: { DB: db },
      request: makePatchRequest([{ blockId: "b1", data: {} }], { selectedId: "b2" }),
    })
    ctx.env.RELEASES_BUCKET.get.mockResolvedValue({
      json: vi.fn().mockResolvedValue({
        title: "Test",
        blocks: [
          { id: "b1", type: "section", data: {} },
          { id: "b2", type: "section", data: {} },
        ],
        selectedId: "b1",
      }),
    })
    ctx.env.RELEASES_BUCKET.put.mockResolvedValue({} as any)
    const response = await onRequestPatch(ctx)
    expect(response.status).toBe(200)
    const putBody = JSON.parse(ctx.env.RELEASES_BUCKET.put.mock.calls[0][1])
    expect(putBody.selectedId).toBe("b2")
  })

  it("returns 500 on error", async () => {
    const { db } = chainableDb()
    const ctx = makeContext({
      env: { DB: db },
      request: makePatchRequest([{ blockId: "b1", data: {} }]),
    })
    ctx.env.RELEASES_BUCKET.get.mockRejectedValue(new Error("R2 error"))
    const response = await onRequestPatch(ctx)
    expect(response.status).toBe(500)
  })

  it("returns 400 when patches exceed the item limit", async () => {
    const patches = Array.from({ length: 501 }, (_, i) => ({ blockId: `b${i}`, data: {} }))
    const response = await onRequestPatch(makeContext({ request: makePatchRequest(patches) }))
    expect(response.status).toBe(400)
    const body = await response.json()
    expect(body.error).toContain("500")
  })

  it("returns 400 when an individual patch is too large", async () => {
    const response = await onRequestPatch(makeContext({
      request: makePatchRequest([{ blockId: "huge", data: { content: "x".repeat(140_000) } }]),
    }))
    expect(response.status).toBe(400)
  })
})
