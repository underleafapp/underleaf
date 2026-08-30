// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestDelete, onRequestOptions } from "./[id]"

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
  const agentSessions = {
    get: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
    list: vi.fn(),
  } as unknown as KVNamespace
  const defaultEnv: Record<string, unknown> = {
    DB: { prepare: vi.fn() } as unknown as D1Database,
    AGENT_SESSIONS: agentSessions,
  }
  const mergedEnv = overrides.env
    ? { ...defaultEnv, ...(overrides.env as Record<string, unknown>) }
    : defaultEnv
  const { env: _env, ...restOverrides } = overrides
  return {
    request: new Request("https://example.com/api/templates/t1"),
    env: mergedEnv,
    data: { logger },
    params: { id: "t1" },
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

describe("onRequestDelete", () => {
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
    const response = await onRequestDelete(makeContext())
    expect(response.status).toBe(429)
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestDelete(makeContext({
      request: new Request("https://example.com/api/templates/t1", { headers: { "x-user-id": "u1" } }),
    }))
    expect(response.status).toBe(401)
  })

  it("returns 400 when template id is missing", async () => {
    const response = await onRequestDelete(makeContext({ params: {} }))
    expect(response.status).toBe(400)
  })

  it("returns 404 when template not found", async () => {
    const ctx = makeContext()
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue([{ id: "t2", name: "Other" }])
    const response = await onRequestDelete(ctx)
    expect(response.status).toBe(404)
  })

  it("deletes a template successfully", async () => {
    const ctx = makeContext()
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue([{ id: "t1", name: "To Delete" }, { id: "t2", name: "Keep" }])
    const response = await onRequestDelete(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.success).toBe(true)
    expect(ctx.env.AGENT_SESSIONS.put).toHaveBeenCalledOnce()
    const stored = JSON.parse(ctx.env.AGENT_SESSIONS.put.mock.calls[0][1])
    expect(stored).toHaveLength(1)
    expect(stored[0].id).toBe("t2")
  })

  it("returns 500 on error", async () => {
    const ctx = makeContext()
    ctx.env.AGENT_SESSIONS.get.mockRejectedValue(new Error("KV error"))
    const response = await onRequestDelete(ctx)
    expect(response.status).toBe(500)
  })
})
