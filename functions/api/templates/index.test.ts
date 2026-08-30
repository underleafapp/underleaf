// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestGet, onRequestPost, onRequestOptions } from "./index"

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
    request: new Request("https://example.com/api/templates"),
    env: mergedEnv,
    data: { logger },
    params: {},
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
    const response = await onRequestGet(makeContext({
      request: new Request("https://example.com/api/templates", { headers: { "x-user-id": "u1" } }),
    }))
    expect(response.status).toBe(401)
  })

  it("returns empty list when no templates stored", async () => {
    const ctx = makeContext()
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue(null)
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.templates).toEqual([])
  })

  it("returns templates list from KV", async () => {
    const templates = [{ id: "t1", name: "My Template", content: [] }]
    const ctx = makeContext()
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue(templates)
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.templates).toHaveLength(1)
    expect(body.templates[0].name).toBe("My Template")
  })

  it("returns 500 on error", async () => {
    const ctx = makeContext()
    ctx.env.AGENT_SESSIONS.get.mockRejectedValue(new Error("KV error"))
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(500)
  })
})

describe("onRequestPost", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u1", email: "t@t.com", name: "T", plan: "free", avatar_url: null, dodo_customer_id: null, created_at: Date.now(), updated_at: Date.now() },
      session: { id: "sess_1" },
    } as any)
  })

  function makePostRequest(body: Record<string, unknown>) {
    return new Request("https://example.com/api/templates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  }

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const response = await onRequestPost(makeContext({ request: makePostRequest({ id: "t1", name: "T" }) }))
    expect(response.status).toBe(429)
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const request = new Request("https://example.com/api/templates", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-id": "u1" },
      body: JSON.stringify({ id: "t1", name: "T" }),
    })
    const response = await onRequestPost(makeContext({ request }))
    expect(response.status).toBe(401)
  })

  it("returns 400 when missing required fields", async () => {
    const response = await onRequestPost(makeContext({ request: makePostRequest({ name: "T" }) }))
    expect(response.status).toBe(400)
    const body = await response.json()
    expect(body.error).toContain("Missing required fields")
  })

  it("creates a new template", async () => {
    const ctx = makeContext({ request: makePostRequest({ id: "t1", name: "New Template", content: [] }) })
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue(null)
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.template.id).toBe("t1")
    expect(body.template.name).toBe("New Template")
    expect(body.template.category).toBe("custom")
    expect(ctx.env.AGENT_SESSIONS.put).toHaveBeenCalledOnce()
  })

  it("updates an existing template", async () => {
    const existing = [{ id: "t1", name: "Old Name", content: [] }]
    const ctx = makeContext({
      request: makePostRequest({ id: "t1", name: "Updated Name", content: [{ id: "b1", type: "p", children: [{ text: "Updated" }] }] }),
    })
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue(existing)
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.template.name).toBe("Updated Name")
  })

  it("returns 500 on error", async () => {
    const ctx = makeContext({ request: makePostRequest({ id: "t1", name: "T", content: [] }) })
    ctx.env.AGENT_SESSIONS.get.mockRejectedValue(new Error("KV error"))
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(500)
  })

  it("rejects new templates when the per-user count cap is reached", async () => {
    const existing = Array.from({ length: 100 }, (_, i) => ({ id: `t${i}`, name: `T${i}` }))
    const ctx = makeContext({ request: makePostRequest({ id: "t-overflow", name: "Overflow", content: [] }) })
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue(existing)
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
    const body = await response.json()
    expect(body.error).toContain("100")
    expect(ctx.env.AGENT_SESSIONS.put).not.toHaveBeenCalled()
  })

  it("rejects a template that exceeds the size limit", async () => {
    // ~1.05 MB: under the request-body cap (~1.06 MB) but over the 1 MB template cap
    const ctx = makeContext({
      request: makePostRequest({ id: "t-huge", name: "Huge", content: [{ id: "huge-node", type: "p", children: [{ text: "x".repeat(1_050_000) }] }] }),
    })
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue(null)
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
  })
})
