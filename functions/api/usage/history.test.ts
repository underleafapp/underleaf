// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestGet, onRequestOptions } from "./history"

vi.mock("../utils/auth", () => ({
  getSessionUser: vi.fn(),
}))

vi.mock("../utils/cors", () => ({
  getCorsHeaders: vi.fn(() => ({ "Access-Control-Allow-Origin": "*" })),
}))

vi.mock("../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

vi.mock("../utils/budget", () => ({
  getBudgetStatus: vi.fn(),
}))

import * as auth from "../utils/auth"
import * as rateLimit from "../utils/rate-limit"
import * as budget from "../utils/budget"

function chainableDb() {
  const allMock = vi.fn().mockResolvedValue({ results: [] })
  const bindMock = vi.fn().mockReturnValue({ all: allMock })
  const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
  return {
    db: { prepare: prepareMock } as unknown as D1Database,
    allMock,
  }
}

function makeContext(overrides: Record<string, unknown> = {}) {
  const { db } = chainableDb()
  const defaultEnv: Record<string, unknown> = { DB: db }
  const mergedEnv = overrides.env
    ? { ...defaultEnv, ...(overrides.env as Record<string, unknown>) }
    : defaultEnv
  const { env: _env, ...rest } = overrides
  return {
    request: new Request("https://example.com/api/usage/history"),
    env: mergedEnv,
    data: { logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() } },
    params: {},
    waitUntil: vi.fn(),
    ...rest,
  } as any
}

describe("usage/history onRequestGet", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u1", plan: "free", email: "a@b.com", name: "A" },
    } as any)
    vi.mocked(budget.getBudgetStatus).mockResolvedValue({
      totalUsed: 0,
      totalLimit: 2500000,
      totalRemaining: 2500000,
      userUsed: 0,
    } as any)
  })

  it("returns 429 when rate limited by user id", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 15 })
    const res = await onRequestGet(makeContext())
    expect(res.status).toBe(429)
    expect(rateLimit.isRateLimited).toHaveBeenCalledWith(expect.any(Object), "u1", 30, 60, "api")
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const res = await onRequestGet(makeContext())
    expect(res.status).toBe(401)
  })

  it("returns history aggregated by tier and today budget status", async () => {
    const { db, allMock } = chainableDb()
    allMock.mockResolvedValue({
      results: [
        { date: "2024-01-01", tier: "total", used_tokens: 100 },
        { date: "2024-01-01", tier: "free", used_tokens: 60 },
        { date: "2024-01-01", tier: "user:u1", used_tokens: 40 },
        { date: "2024-01-02", tier: "total", used_tokens: 200 },
      ],
    })
    const ctx = makeContext({ env: { DB: db } })
    const res = await onRequestGet(ctx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.history).toHaveLength(2)
    expect(body.history[0]).toMatchObject({ date: "2024-01-01", total: 100, free: 60, user: 40 })
    expect(body.today).toBeDefined()
  })

  it("skips weekly premium budget rows in the daily history", async () => {
    const { db, allMock } = chainableDb()
    allMock.mockResolvedValue({
      results: [
        { date: "2024-01-01", tier: "user:u1", used_tokens: 40 },
        { date: "2024-W01", tier: "user:u1", used_tokens: 800 },
      ],
    })
    const ctx = makeContext({ env: { DB: db } })
    const res = await onRequestGet(ctx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.history).toHaveLength(1)
    expect(body.history[0]).toMatchObject({ date: "2024-01-01", user: 40 })
  })

  it("returns 500 on database error", async () => {
    const { db, allMock } = chainableDb()
    allMock.mockRejectedValue(new Error("DB down"))
    const ctx = makeContext({ env: { DB: db } })
    const res = await onRequestGet(ctx)
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error).toBe("Internal server error")
  })
})

describe("onRequestOptions", () => {
  it("returns CORS headers", async () => {
    const res = await onRequestOptions({
      request: new Request("https://example.com/api/usage/history"),
      env: {},
      data: {},
    } as any)
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*")
  })
})
