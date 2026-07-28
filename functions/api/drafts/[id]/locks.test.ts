// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestGet, onRequestOptions } from "./locks"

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
    firstMock, runMock, allMock, bindMock, prepareMock,
  }
}

function makeContext(overrides: Record<string, unknown> = {}) {
  const logger = mockLogger()
  const { db } = chainableDb()
  const defaultEnv: Record<string, unknown> = {
    DB: db,
    AGENT_SESSIONS: { get: vi.fn(), put: vi.fn(), delete: vi.fn(), list: vi.fn() } as unknown as KVNamespace,
    RELEASES_BUCKET: { get: vi.fn(), put: vi.fn(), delete: vi.fn(), list: vi.fn() } as unknown as R2Bucket,
  }
  const mergedEnv = overrides.env
    ? { ...defaultEnv, ...(overrides.env as Record<string, unknown>) }
    : defaultEnv
  const { env: _env, ...restOverrides } = overrides
  return {
    request: new Request("https://example.com/api/drafts/draft_1/locks", { method: "GET" }),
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

describe("onRequestGet", () => {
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

  it("returns 400 when draft id is missing", async () => {
    const response = await onRequestGet(makeContext({ params: {} }))
    expect(response.status).toBe(400)
  })

  it("returns empty locks list when no KV data", async () => {
    const ctx = makeContext()
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue(null)
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.locks).toEqual([])
  })

  it("returns locks from KV, filtering expired ones", async () => {
    const ctx = makeContext()
    const now = Date.now()
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue(JSON.stringify({
      b1: { userId: "u1", userName: "T", userEmail: "t@t.com", acquiredAt: now, expiresAt: now + 60000 },
      b2: { userId: "u2", userName: "Other", userEmail: "o@o.com", acquiredAt: now, expiresAt: now - 1000 },
    }))
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.locks).toHaveLength(1)
    expect(body.locks[0].blockId).toBe("b1")
  })

  it("returns empty locks list when access is not allowed", async () => {
    vi.mocked(permissions.requireDraftAccess).mockResolvedValue({ allowed: false, access: "none" })
    const ctx = makeContext()
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue(JSON.stringify({
      b1: { userId: "u1", userName: "T", userEmail: "t@t.com", acquiredAt: Date.now(), expiresAt: Date.now() + 60000 },
    }))
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.locks).toEqual([])
  })

  it("handles invalid KV JSON gracefully", async () => {
    const ctx = makeContext()
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue("invalid json")
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.locks).toEqual([])
  })

  it("returns 500 on error", async () => {
    const ctx = makeContext()
    ctx.env.AGENT_SESSIONS.get.mockRejectedValue(new Error("KV error"))
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(500)
  })
})
