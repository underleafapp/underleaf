// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestGet, onRequestPost, onRequestOptions } from "./index"

vi.mock("../../../utils/auth", () => ({
  getSessionUser: vi.fn(),
}))

vi.mock("../../../utils/cors", () => ({
  getCorsHeaders: vi.fn(() => ({ "Access-Control-Allow-Origin": "*" })),
  json: vi.fn((data: unknown, status = 200, headers?: Record<string, string>) => {
    return new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json", ...headers },
    })
  }),
}))

vi.mock("../../../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

import * as auth from "../../../utils/auth"
import * as rateLimit from "../../../utils/rate-limit"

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
    request: new Request("https://example.com/api/drafts/draft_1/shares", { method: "GET" }),
    env: mergedEnv,
    data: {},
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

  it("returns 404 when draft is not indexed", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue(null)
    const ctx = makeContext({ env: { DB: db } })
    ctx.env.RELEASES_BUCKET.get.mockResolvedValue(null)
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(404)
  })

  it("returns shares list", async () => {
    const { db, firstMock, allMock } = chainableDb()
    firstMock.mockResolvedValue({ user_id: "u1" })
    allMock.mockResolvedValue({
      results: [
        {
          id: "s1", draft_id: "draft_1", shared_with_user_id: "u2",
          permission: "edit", token: null, expires_at: null,
          created_at: 1000, user_name: "Alice", user_email: "a@a.com", user_avatar_url: null,
        },
      ],
    })
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.shares).toHaveLength(1)
    expect(body.shares[0].permission).toBe("edit")
    expect(body.shares[0].user.email).toBe("a@a.com")
  })

  it("returns 500 on error", async () => {
    const { db, firstMock, allMock } = chainableDb()
    firstMock.mockResolvedValue({ user_id: "u1" })
    allMock.mockRejectedValue(new Error("DB error"))
    const ctx = makeContext({ env: { DB: db } })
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
    return new Request("https://example.com/api/drafts/draft_1/shares", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  }

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const response = await onRequestPost(makeContext({ request: makePostRequest({ email: "a@a.com" }) }))
    expect(response.status).toBe(429)
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestPost(makeContext({ request: makePostRequest({ email: "a@a.com" }) }))
    expect(response.status).toBe(401)
  })

  it("returns 400 when email is missing", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue({ user_id: "u1" })
    const ctx = makeContext({ env: { DB: db }, request: makePostRequest({}) })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
  })

  it("returns 400 for invalid permission", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue({ user_id: "u1" })
    const ctx = makeContext({
      env: { DB: db },
      request: makePostRequest({ email: "a@a.com", permission: "admin" }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
  })

  it("returns 404 when target user does not exist", async () => {
    const { db, firstMock } = chainableDb()
    firstMock
      .mockResolvedValueOnce({ user_id: "u1" })
      .mockResolvedValueOnce(null)
    const ctx = makeContext({
      env: { DB: db },
      request: makePostRequest({ email: "nonexistent@a.com" }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(404)
  })

  it("returns 400 when sharing with self", async () => {
    const { db, firstMock } = chainableDb()
    firstMock
      .mockResolvedValueOnce({ user_id: "u1" })
      .mockResolvedValueOnce({ id: "u1" })
    const ctx = makeContext({
      env: { DB: db },
      request: makePostRequest({ email: "t@t.com" }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
  })

  it("creates a new share", async () => {
    const { db, firstMock } = chainableDb()
    firstMock
      .mockResolvedValueOnce({ user_id: "u1" })
      .mockResolvedValueOnce({ id: "u2" })
      .mockResolvedValueOnce(null)
    const ctx = makeContext({
      env: { DB: db },
      request: makePostRequest({ email: "a@a.com", permission: "edit" }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(201)
    const body = await response.json()
    expect(body.success).toBe(true)
    expect(body.shareId).toBeDefined()
  })

  it("returns 403 when non-owner tries to share", async () => {
    const { db, firstMock } = chainableDb()
    firstMock
      .mockResolvedValueOnce({ user_id: "other_owner" })
      .mockResolvedValueOnce({ id: "u2" })
    const ctx = makeContext({
      env: { DB: db },
      request: makePostRequest({ email: "a@a.com" }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(403)
  })

  it("updates existing share if already shared", async () => {
    const { db, firstMock } = chainableDb()
    firstMock
      .mockResolvedValueOnce({ user_id: "u1" })
      .mockResolvedValueOnce({ id: "u2" })
      .mockResolvedValueOnce({ id: "existing_share" })
    const ctx = makeContext({
      env: { DB: db },
      request: makePostRequest({ email: "a@a.com", permission: "view" }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.updated).toBe(true)
  })

  it("returns 500 on error", async () => {
    const { db, firstMock, runMock } = chainableDb()
    firstMock
      .mockResolvedValueOnce({ user_id: "u1" })
      .mockResolvedValueOnce({ id: "u2" })
      .mockResolvedValueOnce(null)
    runMock.mockRejectedValue(new Error("DB error"))
    const ctx = makeContext({
      env: { DB: db },
      request: makePostRequest({ email: "a@a.com" }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(500)
  })
})
