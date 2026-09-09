// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestPost, onRequestOptions } from "./onboarding-complete"

vi.mock("../utils/auth", () => ({
  getSessionUser: vi.fn(),
}))

vi.mock("../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

import * as auth from "../utils/auth"
import * as rateLimit from "../utils/rate-limit"

function makeMockDb() {
  const calls: string[] = []
  const runStub = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
  const prepareMock = vi.fn((sql: string) => {
    calls.push(sql)
    return {
      bind: vi.fn(() => ({ run: runStub })),
      run: runStub,
    }
  })
  prepareMock._calls = calls
  return { prepare: prepareMock } as unknown as D1Database
}

function makeContext(overrides: Record<string, unknown> = {}) {
  return {
    request: new Request("https://example.com/api/auth/onboarding-complete", { method: "POST" }),
    env: { DB: makeMockDb() },
    data: {},
    params: {},
    waitUntil: vi.fn(),
    ...overrides,
  } as any
}

describe("onRequestPost (onboarding-complete)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(401)
    const body = await response.json()
    expect(body.error).toBe("Authentication required")
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(429)
  })

  it("records the completion timestamp for the signed-in user", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u1", email: "test@example.com", name: "Test", avatar_url: null, plan: "free", whitelisted: 1, onboarding_completed_at: null } as any,
    })
    const db = makeMockDb()
    const response = await onRequestPost(makeContext({ env: { DB: db } }))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.ok).toBe(true)

    const update = db.prepare._calls.find((c: string) => c.includes("UPDATE users SET onboarding_completed_at"))
    expect(update).toBeDefined()
    expect(update).toContain("COALESCE(onboarding_completed_at, ?)")
  })

  it("returns 500 when the database update fails", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u1", email: "test@example.com", name: "Test", avatar_url: null, plan: "free", whitelisted: 1, onboarding_completed_at: null } as any,
    })
    const failingDb = {
      prepare: () => { throw new Error("db down") },
    }
    const logger = { error: vi.fn() }
    const response = await onRequestPost(makeContext({ env: { DB: failingDb }, data: { logger } }))
    expect(response.status).toBe(500)
    const body = await response.json()
    expect(body.error).toBe("Internal server error")
    expect(logger.error).toHaveBeenCalled()
  })

  it("answers OPTIONS with CORS headers", async () => {
    const context = makeContext({ request: new Request("https://example.com/api/auth/onboarding-complete", { method: "OPTIONS", headers: { Origin: "null" } }) })
    const response = await onRequestOptions(context)
    expect(response.status).toBe(200)
    expect(response.headers.get("Access-Control-Allow-Methods")).toContain("POST")
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("null")
    expect(response.headers.get("Access-Control-Allow-Credentials")).toBe("true")
  })
})
