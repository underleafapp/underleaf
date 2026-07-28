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

vi.mock("../../../utils/permissions", () => ({
  ensureDraftIndexed: vi.fn(),
  requireDraftAccess: vi.fn(),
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
    request: new Request("https://example.com/api/drafts/draft_1/comments", { method: "GET" }),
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
    vi.mocked(permissions.ensureDraftIndexed).mockResolvedValue("u1")
    vi.mocked(permissions.requireDraftAccess).mockResolvedValue({ allowed: true, access: "owner", ownerId: "u1" })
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
    vi.mocked(permissions.ensureDraftIndexed).mockResolvedValue(null)
    const response = await onRequestGet(makeContext())
    expect(response.status).toBe(404)
  })

  it("returns comments list", async () => {
    const { db, allMock } = chainableDb()
    allMock.mockResolvedValue({
      results: [
        {
          id: "c1", draft_id: "draft_1", block_id: "b1", parent_id: null,
          author_id: "u1", content: "Great work!",
          resolved_at: null, resolved_by: null,
          created_at: 1000, updated_at: 1000,
          author_name: "T", author_email: "t@t.com", author_avatar_url: null,
        },
      ],
    })
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.comments).toHaveLength(1)
    expect(body.comments[0].id).toBe("c1")
    expect(body.comments[0].content).toBe("Great work!")
    expect(body.comments[0].author.name).toBe("T")
  })

  it("passes block_id and since query params", async () => {
    const { db, bindMock } = chainableDb()
    const ctx = makeContext({
      env: { DB: db },
      request: new Request("https://example.com/api/drafts/draft_1/comments?block_id=b1&since=500"),
    })
    await onRequestGet(ctx)
    const binds = bindMock.mock.calls
    const bindArgs = binds.find(b => b[0] === "draft_1")
    expect(bindArgs).toBeDefined()
  })

  it("returns 500 on error", async () => {
    const { db, allMock } = chainableDb()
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
    vi.mocked(permissions.ensureDraftIndexed).mockResolvedValue("u1")
    vi.mocked(permissions.requireDraftAccess).mockResolvedValue({ allowed: true, access: "owner", ownerId: "u1" })
  })

  function makePostRequest(body: Record<string, unknown>) {
    return new Request("https://example.com/api/drafts/draft_1/comments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  }

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const response = await onRequestPost(makeContext({ request: makePostRequest({ content: "Nice" }) }))
    expect(response.status).toBe(429)
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestPost(makeContext({ request: makePostRequest({ content: "Nice" }) }))
    expect(response.status).toBe(401)
  })

  it("returns 400 when content is missing", async () => {
    const response = await onRequestPost(makeContext({ request: makePostRequest({}) }))
    expect(response.status).toBe(400)
  })

  it("returns 400 when content is empty", async () => {
    const response = await onRequestPost(makeContext({ request: makePostRequest({ content: "" }) }))
    expect(response.status).toBe(400)
  })

  it("returns 403 when user does not have comment permission", async () => {
    vi.mocked(permissions.requireDraftAccess).mockResolvedValue({ allowed: false, access: "view" })
    const response = await onRequestPost(makeContext({ request: makePostRequest({ content: "Nice" }) }))
    expect(response.status).toBe(403)
  })

  it("returns 201 and creates a comment", async () => {
    const { db, firstMock, runMock } = chainableDb()
    firstMock.mockResolvedValue({
      id: "new_comment", draft_id: "draft_1", block_id: null, parent_id: null,
      author_id: "u1", content: "Nice comment",
      resolved_at: null, resolved_by: null,
      created_at: 2000, updated_at: 2000,
      author_name: "T", author_email: "t@t.com", author_avatar_url: null,
    })
    const ctx = makeContext({
      env: { DB: db },
      request: makePostRequest({ content: "Nice comment" }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(201)
    const body = await response.json()
    expect(body.comment).toBeDefined()
    expect(body.comment.content).toBe("Nice comment")
    expect(body.comment.author.name).toBe("T")
  })

  it("returns 404 when parent comment does not exist", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue(null)
    const ctx = makeContext({
      env: { DB: db },
      request: makePostRequest({ content: "Reply", parentId: "nonexistent" }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(404)
  })

  it("returns 500 on error", async () => {
    const { db, runMock } = chainableDb()
    runMock.mockRejectedValue(new Error("DB error"))
    const ctx = makeContext({
      env: { DB: db },
      request: makePostRequest({ content: "Nice" }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(500)
  })
})
