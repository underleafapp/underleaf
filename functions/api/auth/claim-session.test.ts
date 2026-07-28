// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestPost } from "./claim-session"

vi.mock("../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

import * as rateLimit from "../utils/rate-limit"

function makeContext(overrides: Record<string, unknown> = {}) {
  const firstMock = vi.fn()
  const bindMock = vi.fn().mockReturnValue({ first: firstMock })
  const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
  const db = { prepare: prepareMock } as unknown as D1Database

  return {
    request: new Request("https://example.com/api/auth/claim-session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: "sess_123" }),
    }),
    env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
    data: {},
    params: {},
    ...overrides,
    waitUntil: vi.fn(),
  } as any
}

describe("claim-session onRequestPost", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 5 })
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(429)
  })

  it("returns 400 when sessionId is missing", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/auth/claim-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
  })

  it("returns 401 when session is invalid or expired", async () => {
    const firstMock = vi.fn().mockResolvedValue(null)
    const bindMock = vi.fn().mockReturnValue({ first: firstMock })
    const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
    const db = { prepare: prepareMock } as unknown as D1Database

    const ctx = makeContext({ env: { DB: db, AGENT_SESSIONS: {} as KVNamespace } })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(401)
  })

  it("returns 200 with cookie for valid session", async () => {
    const firstMock = vi.fn().mockResolvedValue({ id: "sess_123", expires_at: Date.now() + 86400000 })
    const bindMock = vi.fn().mockReturnValue({ first: firstMock })
    const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
    const db = { prepare: prepareMock } as unknown as D1Database

    const ctx = makeContext({ env: { DB: db, AGENT_SESSIONS: {} as KVNamespace } })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.ok).toBe(true)
    const cookie = response.headers.get("Set-Cookie")
    expect(cookie).toContain("__session=sess_123")
    expect(cookie).toContain("HttpOnly")
    expect(cookie).toContain("Max-Age=")
  })
})
