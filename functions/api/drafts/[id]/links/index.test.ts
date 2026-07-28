// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestPost, onRequestDelete, onRequestOptions } from "./index"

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

vi.mock("../../../utils/permissions", () => ({
  ensureDraftIndexed: vi.fn(),
}))

vi.mock("../../../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

import * as auth from "../../../utils/auth"
import * as permissions from "../../../utils/permissions"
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
    request: new Request("https://example.com/api/drafts/draft_1/links", { method: "POST" }),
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

describe("onRequestPost", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u1", email: "t@t.com", name: "T", plan: "free", avatar_url: null, dodo_customer_id: null, created_at: Date.now(), updated_at: Date.now() },
      session: { id: "sess_1" },
    } as any)
    vi.mocked(permissions.ensureDraftIndexed).mockResolvedValue("u1")
  })

  function makePostRequest(body: Record<string, unknown>) {
    return new Request("https://example.com/api/drafts/draft_1/links", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  }

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const response = await onRequestPost(makeContext({ request: makePostRequest({}) }))
    expect(response.status).toBe(429)
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestPost(makeContext({ request: makePostRequest({}) }))
    expect(response.status).toBe(401)
  })

  it("returns 400 when draft id is missing", async () => {
    const response = await onRequestPost(makeContext({ params: {}, request: makePostRequest({}) }))
    expect(response.status).toBe(400)
  })

  it("returns 404 when draft is not indexed", async () => {
    vi.mocked(permissions.ensureDraftIndexed).mockResolvedValue(null)
    const response = await onRequestPost(makeContext({ request: makePostRequest({}) }))
    expect(response.status).toBe(404)
  })

  it("returns 403 when non-owner tries to create link", async () => {
    vi.mocked(permissions.ensureDraftIndexed).mockResolvedValue("other_owner")
    const response = await onRequestPost(makeContext({ request: makePostRequest({}) }))
    expect(response.status).toBe(403)
  })

  it("returns 400 for invalid permission", async () => {
    const ctx = makeContext({ request: makePostRequest({ permission: "superadmin" }) })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
  })

  it("creates a new link share", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue(null)
    const ctx = makeContext({ env: { DB: db }, request: makePostRequest({ permission: "edit" }) })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(201)
    const body = await response.json()
    expect(body.success).toBe(true)
    expect(body.token).toBeDefined()
    expect(body.permission).toBe("edit")
  })

  it("updates existing link share if one already exists", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue({ id: "existing_link", token: "existing_token" })
    const ctx = makeContext({ env: { DB: db }, request: makePostRequest({ permission: "view" }) })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.success).toBe(true)
    expect(body.token).toBe("existing_token")
  })

  it("returns 500 on error", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockRejectedValue(new Error("DB error"))
    const ctx = makeContext({ env: { DB: db }, request: makePostRequest({}) })
    const response = await onRequestPost(ctx)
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
    vi.mocked(permissions.ensureDraftIndexed).mockResolvedValue("u1")
  })

  function makeDeleteRequest() {
    return new Request("https://example.com/api/drafts/draft_1/links", { method: "DELETE" })
  }

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const response = await onRequestDelete(makeContext({ request: makeDeleteRequest() }))
    expect(response.status).toBe(429)
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestDelete(makeContext({ request: makeDeleteRequest() }))
    expect(response.status).toBe(401)
  })

  it("returns 404 when draft is not indexed", async () => {
    vi.mocked(permissions.ensureDraftIndexed).mockResolvedValue(null)
    const response = await onRequestDelete(makeContext({ request: makeDeleteRequest() }))
    expect(response.status).toBe(404)
  })

  it("returns 403 when non-owner tries to delete link", async () => {
    vi.mocked(permissions.ensureDraftIndexed).mockResolvedValue("other_owner")
    const response = await onRequestDelete(makeContext({ request: makeDeleteRequest() }))
    expect(response.status).toBe(403)
  })

  it("deletes link shares", async () => {
    const { db, runMock } = chainableDb()
    const ctx = makeContext({ env: { DB: db }, request: makeDeleteRequest() })
    const response = await onRequestDelete(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.success).toBe(true)
  })

  it("returns 500 on error", async () => {
    const { db, runMock } = chainableDb()
    runMock.mockRejectedValue(new Error("DB error"))
    const ctx = makeContext({ env: { DB: db }, request: makeDeleteRequest() })
    const response = await onRequestDelete(ctx)
    expect(response.status).toBe(500)
  })
})
