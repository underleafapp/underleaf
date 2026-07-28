// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestPost } from "./join"

vi.mock("../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

import * as rateLimit from "../utils/rate-limit"

function makeMockDb(overrides?: {
  existingWaitlist?: { id: string; position: number; status: string } | null
  maxPos?: number
}) {
  const calls: string[] = []
  const batchMock = vi.fn().mockResolvedValue([])

  const prepareMock = vi.fn((sql: string) => {
    calls.push(sql)

    const bindStub = vi.fn(() => {
      if (sql.includes("FROM waitlist WHERE email")) {
        return { first: vi.fn().mockResolvedValue(overrides?.existingWaitlist ?? null) }
      }
      return { first: vi.fn().mockResolvedValue(null), run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }) }
    })

    const firstStub = vi.fn(() => {
      if (sql.includes("COALESCE(MAX(position)")) {
        return Promise.resolve({ max_pos: overrides?.maxPos ?? 5 })
      }
      return Promise.resolve(null)
    })

    const runStub = vi.fn().mockResolvedValue({ meta: { changes: 1 } })

    return { bind: bindStub, first: firstStub, run: runStub } as any
  })
  prepareMock._calls = calls
  return { prepare: prepareMock, batch: batchMock } as unknown as D1Database
}

function makeContext(overrides: Record<string, unknown> = {}) {
  return {
    request: new Request("https://example.com/api/waitlist/join", {
      method: "POST",
      body: JSON.stringify({ email: "new@example.com" }),
    }),
    env: { DB: makeMockDb() },
    data: {},
    params: {},
    waitUntil: vi.fn(),
    ...overrides,
  } as any
}

describe("onRequestPost (join)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(429)
  })

  it("returns 400 when email is missing", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/waitlist/join", {
        method: "POST", body: JSON.stringify({}),
      }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
  })

  it("returns 400 when email is invalid", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/waitlist/join", {
        method: "POST", body: JSON.stringify({ email: "not-an-email" }),
      }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
  })

  it("returns existing entry when email already on waitlist", async () => {
    const db = makeMockDb({
      existingWaitlist: { id: "wl_1", position: 3, status: "waiting" },
    })
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.position).toBe(3)
  })

  it("joins waitlist", async () => {
    const db = makeMockDb()
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.position).toBe(6)
    expect(body.status).toBe("waiting")
  })

  it("lowercases and trims email", async () => {
    const db = makeMockDb({ existingWaitlist: { id: "wl_1", position: 3, status: "waiting" } })
    const ctx = makeContext({
      env: { DB: db },
      request: new Request("https://example.com/api/waitlist/join", {
        method: "POST",
        body: JSON.stringify({ email: "  UPPER@Example.COM  " }),
      }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.position).toBe(3)
  })
})
