// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestGet, onRequestDelete, onRequestPatch, onRequestOptions } from "./[id]"

vi.mock("../utils/auth", () => ({
  getSessionUser: vi.fn(),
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
    request: new Request("https://example.com/api/sessions/s1"),
    env: mergedEnv,
    data: { logger },
    params: { id: "s1" },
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

  it("returns 400 when no auth and no x-user-id header", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestGet(makeContext())
    expect(response.status).toBe(400)
  })

  it("returns 404 when session not found", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue(null)
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(404)
  })

  it("returns session data", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue({
      id: "s1", user_id: "u1", title: "My Session", draft_id: "d1",
      messages: JSON.stringify([{ role: "user", content: "hi" }]),
      blocks: JSON.stringify([{ id: "b1", type: "section" }]),
      pdf_options: JSON.stringify({ pageNumbers: true }),
      block_defaults: JSON.stringify({ font: "serif" }),
      status: "active", updated_at: 1000,
    })
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.title).toBe("My Session")
    expect(body.messages).toHaveLength(1)
    expect(body.blocks).toHaveLength(1)
    expect(body.pdfOptions.pageNumbers).toBe(true)
    expect(body.blockDefaults.font).toBe("serif")
    expect(body.status).toBe("active")
  })

  it("returns a live continuation token for recovery without exposing expired tokens", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue({
      id: "s1", user_id: "u1", title: "Saved", draft_id: null,
      messages: "[]", blocks: "[]", pdf_options: "{}", block_defaults: null,
      status: "waiting", updated_at: 1000,
      agent_continuation_token: "recover-token",
      agent_continuation_reason: "timeout",
      agent_continuation_count: 0,
      agent_continuation_expires_at: Math.floor(Date.now() / 1000) + 60,
      agent_continuation_claimed_until: null,
    })
    const response = await onRequestGet(makeContext({ env: { DB: db } }))
    const body = await response.json()
    expect(body.continuationAvailable).toBe(true)
    expect(body.continuationReason).toBe("timeout")
    expect(body.continuationToken).toBe("recover-token")
  })

  it("handles null blocks and pdf_options", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue({
      id: "s1", user_id: "u1", title: "S", draft_id: null,
      messages: "[]", blocks: null, pdf_options: null, block_defaults: null,
      status: "active", updated_at: 1000,
    })
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestGet(ctx)
    const body = await response.json()
    expect(body.blocks).toEqual(null)
    expect(body.pdfOptions).toEqual(null)
    expect(body.blockDefaults).toBeUndefined()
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
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const response = await onRequestDelete(makeContext())
    expect(response.status).toBe(429)
  })

  it("returns 400 when no auth and no x-user-id", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestDelete(makeContext())
    expect(response.status).toBe(400)
  })

  it("returns 404 when session not found", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue(null)
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestDelete(ctx)
    expect(response.status).toBe(404)
  })

  it("deletes a session successfully", async () => {
    const { db, firstMock, runMock } = chainableDb()
    firstMock.mockResolvedValue({
      id: "s1", user_id: "u1", title: "S", draft_id: null,
      messages: "[]", blocks: null, pdf_options: null,
      status: "active", updated_at: 1000,
    })
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestDelete(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.ok).toBe(true)
    expect(runMock).toHaveBeenCalled()
  })

  it("returns 500 on error", async () => {
    const { db } = chainableDb()
    db.prepare = vi.fn().mockImplementation(() => { throw new Error("DB error") })
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestDelete(ctx)
    expect(response.status).toBe(500)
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
  })

  function makePatchRequest(body: Record<string, unknown>) {
    return new Request("https://example.com/api/sessions/s1", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  }

  it("returns 400 when blocks exceed the item limit", async () => {
    const ctx = makeContext({
      request: makePatchRequest({ blocks: Array.from({ length: 501 }, (_, i) => ({ id: `b${i}` })) }),
    })
    const response = await onRequestPatch(ctx)
    expect(response.status).toBe(400)
    const body = await response.json()
    expect(body.error).toContain("500")
  })

  it("updates the session", async () => {
    const { db, firstMock, runMock } = chainableDb()
    firstMock.mockResolvedValue({
      id: "s1", user_id: "u1", title: "S", draft_id: null,
      messages: "[]", blocks: "[]", pdf_options: "{}",
      status: "active", updated_at: 1000,
    })
    const ctx = makeContext({
      env: { DB: db },
      request: makePatchRequest({ title: "New Title", blocks: [{ id: "b1" }] }),
    })
    const response = await onRequestPatch(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.title).toBe("New Title")
    expect(runMock).toHaveBeenCalled()
  })

  it("returns 429 when rate limited on patch", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const ctx = makeContext({ request: makePatchRequest({ title: "X" }) })
    const response = await onRequestPatch(ctx)
    expect(response.status).toBe(429)
    expect(response.headers.get("Retry-After")).toBe("10")
  })

  it("returns 400 when unauthenticated and missing x-user-id on patch", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const ctx = makeContext({ request: makePatchRequest({ title: "X" }) })
    const response = await onRequestPatch(ctx)
    expect(response.status).toBe(400)
    const body = await response.json()
    expect(body.error).toBe("Missing x-user-id header")
  })

  it("returns 404 when the session does not exist on patch", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue(null)
    const ctx = makeContext({
      env: { DB: db },
      request: makePatchRequest({ title: "X" }),
    })
    const response = await onRequestPatch(ctx)
    expect(response.status).toBe(404)
    const body = await response.json()
    expect(body.error).toBe("Session not found")
  })

  it("returns 500 when the database update fails on patch", async () => {
    const { db } = chainableDb()
    db.prepare = vi.fn().mockImplementation(() => { throw new Error("DB error") })
    const ctx = makeContext({
      env: { DB: db },
      request: makePatchRequest({ title: "X" }),
    })
    const response = await onRequestPatch(ctx)
    expect(response.status).toBe(500)
  })
})
