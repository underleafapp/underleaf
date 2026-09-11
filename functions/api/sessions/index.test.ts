// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestGet, onRequestOptions } from "./index"

vi.mock("../utils/auth", () => ({
  getContextSessionUser: vi.fn(),
}))

vi.mock("../utils/cors", () => ({
  getCorsHeaders: vi.fn(() => ({ "Access-Control-Allow-Origin": "*" })),
}))

vi.mock("../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

import * as auth from "../utils/auth"
import * as rateLimit from "../utils/rate-limit"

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
    AGENT_SESSIONS: {} as KVNamespace,
  }
  const mergedEnv = overrides.env
    ? { ...defaultEnv, ...(overrides.env as Record<string, unknown>) }
    : defaultEnv
  const { env: _env, ...restOverrides } = overrides
  return {
    request: new Request("https://example.com/api/sessions"),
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
    vi.mocked(auth.getContextSessionUser).mockResolvedValue({
      user: { id: "u1", email: "t@t.com", name: "T", plan: "free", avatar_url: null, dodo_customer_id: null, created_at: Date.now(), updated_at: Date.now() },
      session: { id: "sess_1" },
    } as any)
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const response = await onRequestGet(makeContext())
    expect(response.status).toBe(429)
  })

  it("requires an authenticated session", async () => {
    vi.mocked(auth.getContextSessionUser).mockResolvedValue(null)
    const response = await onRequestGet(makeContext())
    expect(response.status).toBe(401)
  })

  it("returns empty list when no sessions exist", async () => {
    const { db, allMock } = chainableDb()
    allMock.mockResolvedValue({ results: [] })
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body).toEqual([])
  })

  it("returns sessions list from DB", async () => {
    const { db, allMock } = chainableDb()
    allMock.mockResolvedValue({
      results: [
        { id: "s1", title: "Session 1", updated_at: 1000, draft_id: "d1" },
        { id: "s2", title: "Session 2", updated_at: 2000, draft_id: null },
      ],
    })
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body).toHaveLength(2)
    expect(body[0].title).toBe("Session 1")
    expect(body[0].draftId).toBe("d1")
    expect(body[1].draftId).toBeUndefined()
  })

  it("clamps a hostile offset before binding it into the D1 query", async () => {
    const { db, bindMock } = chainableDb()
    const response = await onRequestGet(makeContext({
      env: { DB: db },
      request: new Request("https://example.com/api/sessions?limit=99999&offset=999999999"),
    }))
    expect(response.status).toBe(200)
    expect(bindMock).toHaveBeenCalledWith("u1", 500, 10_000)
  })

  it("rejects a caller-selected x-user-id", async () => {
    vi.mocked(auth.getContextSessionUser).mockResolvedValue(null)
    const { db, allMock } = chainableDb()
    allMock.mockResolvedValue({ results: [] })
    const ctx = makeContext({
      env: { DB: db },
      request: new Request("https://example.com/api/sessions", {
        headers: { "x-user-id": "anon-1" },
      }),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(401)
  })

  it("rejects requests when session lookup fails", async () => {
    vi.mocked(auth.getContextSessionUser).mockRejectedValue(new Error("DB down"))
    const { db, bindMock } = chainableDb()
    bindMock.mockReturnValue({ first: vi.fn().mockResolvedValue(null), run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }), all: vi.fn().mockResolvedValue({ results: [] }) })
    const ctx = makeContext({
      env: { DB: db },
      request: new Request("https://example.com/api/sessions", {
        headers: { "x-user-id": "anon-1" },
      }),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(401)
  })

  it("falls back to 'Untitled Session' for rows with a null or empty title", async () => {
    const { db, allMock } = chainableDb()
    allMock.mockResolvedValue({
      results: [
        { id: "s1", title: null, updated_at: 1000, draft_id: null },
        { id: "s2", title: "", updated_at: 2000, draft_id: null },
      ],
    })
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestGet(ctx)
    const body = await response.json()
    expect(body[0].title).toBe("Untitled Session")
    expect(body[1].title).toBe("Untitled Session")
  })

  it("returns 500 on error", async () => {
    const { db } = chainableDb()
    db.prepare = vi.fn().mockImplementation(() => { throw new Error("DB error") })
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(500)
  })
})
