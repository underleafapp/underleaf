// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestGet, onRequestOptions, onRequestDelete } from "./index"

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

vi.mock("../utils/drafts", () => ({
  deleteDraftResource: vi.fn(),
}))

import * as auth from "../utils/auth"
import * as rateLimit from "../utils/rate-limit"
import * as drafts from "../utils/drafts"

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
    RELEASES_BUCKET: { get: vi.fn(), put: vi.fn(), delete: vi.fn(), list: vi.fn() } as unknown as R2Bucket,
  }
  const mergedEnv = overrides.env
    ? { ...defaultEnv, ...(overrides.env as Record<string, unknown>) }
    : defaultEnv
  const { env: _env, ...restOverrides } = overrides
  return {
    request: new Request("https://example.com/api/drafts"),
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
    const response = await onRequestGet(makeContext())
    expect(response.status).toBe(401)
  })

  it("returns 401 when x-user-id header is also missing", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestGet(makeContext({
      request: new Request("https://example.com/api/drafts"),
    }))
    expect(response.status).toBe(401)
  })

  it("returns empty lists when no drafts exist", async () => {
    const { db, allMock } = chainableDb()
    allMock.mockResolvedValue({ results: [] })
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.drafts).toEqual([])
  })

  it("returns drafts list", async () => {
    const { db, allMock } = chainableDb()
    allMock.mockResolvedValue({
      results: [
        { id: "d1", title: "My Draft", updated_at: 1000, block_count: 3, version: 2 },
      ],
    })
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.drafts).toHaveLength(1)
    expect(body.drafts[0].title).toBe("My Draft")
  })

  it("uses x-user-id header fallback when session missing", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const { db } = chainableDb()
    const ctx = makeContext({
      env: { DB: db },
      request: new Request("https://example.com/api/drafts", {
        headers: { "x-user-id": "anon-1" },
      }),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
  })

  it("returns 500 on error", async () => {
    const { db } = chainableDb()
    db.prepare = vi.fn().mockImplementation(() => { throw new Error("DB error") })
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(500)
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
    vi.mocked(drafts.deleteDraftResource).mockResolvedValue("ok")
  })

  function makeDeleteRequest(body: unknown) {
    return new Request("https://example.com/api/drafts", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  }

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const response = await onRequestDelete(makeContext({ request: makeDeleteRequest({ ids: ["d1"] }) }))
    expect(response.status).toBe(429)
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestDelete(makeContext({ request: makeDeleteRequest({ ids: ["d1"] }) }))
    expect(response.status).toBe(401)
  })

  it("returns 400 on invalid JSON body", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/drafts", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: "{not json",
      }),
    })
    const response = await onRequestDelete(ctx)
    expect(response.status).toBe(400)
  })

  it("returns 400 when ids is missing", async () => {
    const response = await onRequestDelete(makeContext({ request: makeDeleteRequest({}) }))
    expect(response.status).toBe(400)
  })

  it("returns 400 when ids is empty", async () => {
    const response = await onRequestDelete(makeContext({ request: makeDeleteRequest({ ids: [] }) }))
    expect(response.status).toBe(400)
  })

  it("returns 400 when ids contains no valid strings", async () => {
    const response = await onRequestDelete(makeContext({ request: makeDeleteRequest({ ids: [123, "", null] }) }))
    expect(response.status).toBe(400)
  })

  it("returns 400 when more than 100 ids", async () => {
    const ids = Array.from({ length: 101 }, (_, i) => `d${i}`)
    const response = await onRequestDelete(makeContext({ request: makeDeleteRequest({ ids }) }))
    expect(response.status).toBe(400)
    expect(drafts.deleteDraftResource).not.toHaveBeenCalled()
  })

  it("deletes owned drafts and returns the deleted count", async () => {
    const response = await onRequestDelete(makeContext({ request: makeDeleteRequest({ ids: ["d1", "d2"] }) }))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body).toEqual({ success: true, deleted: 2 })
    expect(drafts.deleteDraftResource).toHaveBeenCalledTimes(2)
    expect(drafts.deleteDraftResource).toHaveBeenCalledWith(expect.anything(), expect.anything(), "d1", "u1", "")
  })

  it("filters out non-string ids and dedupes", async () => {
    const response = await onRequestDelete(makeContext({ request: makeDeleteRequest({ ids: ["d1", "d1", 42, ""] }) }))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.deleted).toBe(1)
    expect(drafts.deleteDraftResource).toHaveBeenCalledTimes(1)
    expect(drafts.deleteDraftResource).toHaveBeenCalledWith(expect.anything(), expect.anything(), "d1", "u1", "")
  })

  it("skips drafts that are missing or not owned", async () => {
    vi.mocked(drafts.deleteDraftResource)
      .mockResolvedValueOnce("ok")
      .mockResolvedValueOnce("not-found")
      .mockResolvedValueOnce("forbidden")
    const response = await onRequestDelete(makeContext({ request: makeDeleteRequest({ ids: ["d1", "d2", "d3"] }) }))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.deleted).toBe(1)
  })

  it("returns 500 on error", async () => {
    vi.mocked(drafts.deleteDraftResource).mockRejectedValue(new Error("R2 error"))
    const response = await onRequestDelete(makeContext({ request: makeDeleteRequest({ ids: ["d1"] }) }))
    expect(response.status).toBe(500)
  })
})
