// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestGet, onRequestPut, onRequestDelete, onRequestOptions } from "./[id]"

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

vi.mock("../utils/permissions", () => ({
  ensureDraftIndexed: vi.fn(),
  requireDraftAccess: vi.fn(),
}))

vi.mock("../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

import * as auth from "../utils/auth"
import * as permissions from "../utils/permissions"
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
    firstMock, runMock, bindMock, prepareMock,
  }
}

function makeContext(overrides: Record<string, unknown> = {}) {
  const logger = mockLogger()
  const { db } = chainableDb()
  const defaultEnv: Record<string, unknown> = {
    DB: db,
    AGENT_SESSIONS: {} as KVNamespace,
    DATA_BUCKET: { get: vi.fn(), put: vi.fn(), delete: vi.fn(), list: vi.fn() } as unknown as R2Bucket,
  }
  const mergedEnv = overrides.env
    ? { ...defaultEnv, ...(overrides.env as Record<string, unknown>) }
    : defaultEnv
  const { env: _env, ...restOverrides } = overrides
  return {
    request: new Request("https://example.com/api/drafts/draft_1"),
    env: mergedEnv,
    data: { logger },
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

  it("returns 401 when user not authenticated", async () => {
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

  it("returns 404 when R2 object is missing", async () => {
    const ctx = makeContext()
    ctx.env.DATA_BUCKET.get.mockResolvedValue(null)
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(404)
  })

  it("returns draft data with _version", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue({ version: 3 })
    const ctx = makeContext({ env: { DB: db } })
    const draftData = { title: "Test", blocks: [] }
    ctx.env.DATA_BUCKET.get.mockResolvedValue({
      json: vi.fn().mockResolvedValue(draftData),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.title).toBe("Test")
    expect(body._version).toBe(3)
  })

  it("returns only bounded preview fields for preview requests", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue({ version: 4, user_id: "u1" })
    const ctx = makeContext({
      env: { DB: db },
      request: new Request("https://example.com/api/drafts/draft_1?preview=1"),
    })
    ctx.env.DATA_BUCKET.get.mockResolvedValue({
      json: vi.fn().mockResolvedValue({
        version: 2,
        title: "Preview me",
        content: [
          { id: "h1", type: "h1", children: [{ text: "Actual heading" }] },
          { id: "p1", type: "p", children: [{ text: "Actual body" }] },
        ],
        publishing: { fontFamily: "Private font setting" },
      }),
    })

    const response = await onRequestGet(ctx)
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body).toEqual({
      id: "draft_1",
      title: "Preview me",
      blocks: [
        { kind: "heading", label: "Heading", text: "Actual heading" },
        { kind: "body", label: "Paragraph", text: "Actual body" },
      ],
    })
    expect(JSON.stringify(body)).not.toContain("Private font setting")
  })

  it("uses default version 1 when DB row missing", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue(null)
    const ctx = makeContext({ env: { DB: db } })
    ctx.env.DATA_BUCKET.get.mockResolvedValue({
      json: vi.fn().mockResolvedValue({ title: "T", blocks: [] }),
    })
    const response = await onRequestGet(ctx)
    const body = await response.json()
    expect(body._version).toBe(1)
  })

  it("re-indexes a row missing from D1 before serving the R2 object", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue(null)
    const ctx = makeContext({ env: { DB: db } })
    ctx.env.DATA_BUCKET.get.mockResolvedValue({
      json: vi.fn().mockResolvedValue({ title: "Recovered", blocks: [] }),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    expect(permissions.ensureDraftIndexed).toHaveBeenCalledTimes(1)
    const callArgs = vi.mocked(permissions.ensureDraftIndexed).mock.calls[0]
    expect(callArgs[2]).toBe("draft_1")
    expect(callArgs[3]).toBe("u1")
    const body = await response.json()
    expect(body.title).toBe("Recovered")
    expect(body._version).toBe(1)
  })

  it("skips ensureDraftIndexed when the row already exists", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue({ version: 7, user_id: "u1" })
    const ctx = makeContext({ env: { DB: db } })
    ctx.env.DATA_BUCKET.get.mockResolvedValue({
      json: vi.fn().mockResolvedValue({ title: "Row", blocks: [] }),
    })
    const response = await onRequestGet(ctx)
    const body = await response.json()
    expect(body._version).toBe(7)
    expect(permissions.ensureDraftIndexed).not.toHaveBeenCalled()
  })

  it("returns 404 when the draft belongs to another user", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue({ version: 3, user_id: "user-A" })
    const ctx = makeContext({ env: { DB: db } })
    ctx.env.DATA_BUCKET.get.mockResolvedValue({
      json: vi.fn().mockResolvedValue({ title: "Secret", blocks: [] }),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(404)
    expect(permissions.ensureDraftIndexed).not.toHaveBeenCalled()
    expect(ctx.env.DATA_BUCKET.get).not.toHaveBeenCalled()
  })

  it("serves the draft when the row owner matches the x-user-id", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue({ version: 5, user_id: "anon-user" })
    const ctx = makeContext({
      env: { DB: db },
      request: new Request("https://example.com/api/drafts/draft_1", { headers: { "x-user-id": "anon-user" } }),
    })
    ctx.env.DATA_BUCKET.get.mockResolvedValue({
      json: vi.fn().mockResolvedValue({ title: "Mine", blocks: [] }),
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.title).toBe("Mine")
  })

  it("returns 500 on error", async () => {
    const ctx = makeContext()
    ctx.env.DATA_BUCKET.get.mockRejectedValue(new Error("R2 error"))
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(500)
  })
})

describe("onRequestPut", () => {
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

  function makePutRequest(body: Record<string, unknown>) {
    return new Request("https://example.com/api/drafts/draft_1", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  }

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const response = await onRequestPut(makeContext({ request: makePutRequest({ title: "T", blocks: [] }) }))
    expect(response.status).toBe(429)
  })

  it("returns 401 when user not authenticated", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestPut(makeContext({ request: makePutRequest({ title: "T", blocks: [] }) }))
    expect(response.status).toBe(401)
  })

  it("returns 400 when draft id is missing", async () => {
    const response = await onRequestPut(makeContext({ params: {}, request: makePutRequest({ title: "T", blocks: [] }) }))
    expect(response.status).toBe(400)
  })

  it("returns 400 when body has no title or blocks", async () => {
    const response = await onRequestPut(makeContext({ request: makePutRequest({}) }))
    expect(response.status).toBe(400)
  })

  it("returns 409 on version conflict", async () => {
    const { db, firstMock } = chainableDb()
    // first() returns version 2 when client sent version 1
    firstMock.mockResolvedValue({ version: 2, user_id: "u1" })
    const ctx = makeContext({
      env: { DB: db },
      request: makePutRequest({ title: "T", blocks: [], clientVersion: 1 }),
    })
    ctx.env.DATA_BUCKET.put.mockResolvedValue({} as any)
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(409)
    const body = await response.json()
    expect(body.error).toBe("Version conflict")
  })

  it("returns 200 and creates/updates the draft", async () => {
    const { db, firstMock, runMock } = chainableDb()
    firstMock
      .mockResolvedValueOnce(null)  // version check: no current version
      .mockResolvedValueOnce({ version: 1 })  // post-update version read
    const ctx = makeContext({
      env: { DB: db },
      request: makePutRequest({
        title: "My Draft",
        blocks: [{ id: "b1", type: "section", data: {} }],
        pdfOptions: { pageNumbers: true },
      }),
    })
    ctx.env.DATA_BUCKET.put.mockResolvedValue({} as any)
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.success).toBe(true)
    expect(ctx.env.DATA_BUCKET.put).toHaveBeenCalled()
  })

  it("indexes V2 payloads by top-level content node count", async () => {
    const { db, firstMock, bindMock } = chainableDb()
    firstMock
      .mockResolvedValueOnce(null) // version check: no current version
      .mockResolvedValueOnce({ version: 1 }) // post-update version read
    const ctx = makeContext({
      env: { DB: db },
      request: makePutRequest({
        version: 2,
        id: "draft_1",
        title: "V2 doc",
        content: [
          { id: "n1", type: "h1", children: [{ text: "Intro" }] },
          { id: "n2", type: "p", children: [{ text: "Body" }] },
        ],
      }),
    })
    ctx.env.DATA_BUCKET.put.mockResolvedValue({} as any)
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(200)
    // INSERT binds: (draftId, ownerId, title, updatedAt, blockCount, ...).
    const insertBind = bindMock.mock.calls.find(
      (call) => call[0] === "draft_1" && call.length === 10,
    )
    expect(insertBind).toBeDefined()
    expect(insertBind![4]).toBe(2)
  })

  it("rejects V2 content nodes without Plate identity", async () => {
    const response = await onRequestPut(makeContext({
      request: makePutRequest({
        version: 2,
        id: "draft_1",
        title: "V2 doc",
        content: [{ type: "p", children: [{ text: "missing id" }] }],
      }),
    }))
    expect(response.status).toBe(400)
  })

  it("lets first-time save through when ownerId not found", async () => {
    vi.mocked(permissions.ensureDraftIndexed).mockResolvedValue(null)
    vi.mocked(permissions.requireDraftAccess).mockResolvedValue({ allowed: false, access: "none" })
    const { db, firstMock } = chainableDb()
    firstMock
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ version: 1 })
    const ctx = makeContext({
      env: { DB: db },
      request: makePutRequest({ title: "T", blocks: [] }),
    })
    ctx.env.DATA_BUCKET.put.mockResolvedValue({} as any)
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(200)
  })

  it("returns 500 on error", async () => {
    const ctx = makeContext({ request: makePutRequest({ title: "T", blocks: [] }) })
    ctx.env.DATA_BUCKET.put.mockRejectedValue(new Error("R2 error"))
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(500)
  })

  it("returns 400 when blocks exceed the 500 item limit", async () => {
    const blocks = Array.from({ length: 501 }, (_, i) => ({ id: `b${i}`, type: "section", data: {} }))
    const response = await onRequestPut(makeContext({ request: makePutRequest({ title: "T", blocks }) }))
    expect(response.status).toBe(400)
    const body = await response.json()
    expect(body.error).toContain("500")
  })

  it("returns 400 when an individual block is too large", async () => {
    const blocks = [{ id: "huge", type: "code", data: { code: "x".repeat(300_000) } }]
    const response = await onRequestPut(makeContext({ request: makePutRequest({ title: "T", blocks }) }))
    expect(response.status).toBe(400)
  })

  it("returns 400 when the title exceeds the character limit", async () => {
    const response = await onRequestPut(makeContext({
      request: makePutRequest({ title: "T".repeat(501), blocks: [] }),
    }))
    expect(response.status).toBe(400)
  })

  it("returns 413 when the Content-Length exceeds the body cap", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/drafts/draft_1", {
        method: "PUT",
        headers: { "Content-Type": "application/json", "Content-Length": "100000000" },
        body: "",
      }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(413)
  })

  it("returns 404 when the draft belongs to another user", async () => {
    vi.mocked(permissions.ensureDraftIndexed).mockResolvedValue("user-A")
    const response = await onRequestPut(makeContext({ request: makePutRequest({ title: "T", blocks: [] }) }))
    expect(response.status).toBe(404)
  })

  it("records marketplace template usage on first save", async () => {
    vi.mocked(permissions.ensureDraftIndexed).mockResolvedValue(null)
    const { db, firstMock, prepareMock, runMock } = chainableDb()
    firstMock
      .mockResolvedValueOnce({ version: 1 })
      .mockResolvedValueOnce({ author_id: "other-author" })
    runMock.mockResolvedValue({ meta: { changes: 1 } })
    const ctx = makeContext({
      env: { DB: db },
      request: makePutRequest({ title: "T", blocks: [], template: "market-t1" }),
    })
    ctx.env.DATA_BUCKET.put.mockResolvedValue({} as any)
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(200)
    const sqls = prepareMock.mock.calls.map((c: string[]) => c[0])
    expect(sqls.some((s) => s.includes("INSERT INTO marketplace_template_usage"))).toBe(true)
    expect(sqls.some((s) => s.includes("usage_count = usage_count + 1"))).toBe(true)
  })

  it("does not double count usage when the user already used the template", async () => {
    vi.mocked(permissions.ensureDraftIndexed).mockResolvedValue(null)
    const { db, firstMock, prepareMock, runMock } = chainableDb()
    firstMock
      .mockResolvedValueOnce({ version: 1 })
      .mockResolvedValueOnce({ author_id: "other-author" })
    runMock
      .mockResolvedValueOnce({ meta: { changes: 0 } })  // usage insert conflicts
    const ctx = makeContext({
      env: { DB: db },
      request: makePutRequest({ title: "T", blocks: [], template: "market-t1" }),
    })
    ctx.env.DATA_BUCKET.put.mockResolvedValue({} as any)
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(200)
    const sqls = prepareMock.mock.calls.map((c: string[]) => c[0])
    expect(sqls.some((s) => s.includes("INSERT INTO marketplace_template_usage"))).toBe(true)
    expect(sqls.some((s) => s.includes("usage_count = usage_count + 1"))).toBe(false)
  })

  it("skips usage when the author uses their own template", async () => {
    vi.mocked(permissions.ensureDraftIndexed).mockResolvedValue(null)
    const { db, firstMock, prepareMock } = chainableDb()
    firstMock
      .mockResolvedValueOnce({ version: 1 })
      .mockResolvedValueOnce({ author_id: "u1" })
    const ctx = makeContext({
      env: { DB: db },
      request: makePutRequest({ title: "T", blocks: [], template: "market-t1" }),
    })
    ctx.env.DATA_BUCKET.put.mockResolvedValue({} as any)
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(200)
    const sqls = prepareMock.mock.calls.map((c: string[]) => c[0])
    expect(sqls.some((s) => s.includes("marketplace_template_usage"))).toBe(false)
  })

  it("ignores non-marketplace templates", async () => {
    vi.mocked(permissions.ensureDraftIndexed).mockResolvedValue(null)
    const { db, firstMock, prepareMock } = chainableDb()
    firstMock.mockResolvedValueOnce({ version: 1 })
    const ctx = makeContext({
      env: { DB: db },
      request: makePutRequest({ title: "T", blocks: [], template: "blank" }),
    })
    ctx.env.DATA_BUCKET.put.mockResolvedValue({} as any)
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(200)
    const sqls = prepareMock.mock.calls.map((c: string[]) => c[0])
    expect(sqls.some((s) => s.includes("marketplace_template_usage"))).toBe(false)
  })

  it("skips usage tracking for existing drafts", async () => {
    const { db, firstMock, prepareMock } = chainableDb()
    firstMock.mockResolvedValueOnce({ version: 1 })
    const ctx = makeContext({
      env: { DB: db },
      request: makePutRequest({ title: "T", blocks: [], template: "market-t1" }),
    })
    ctx.env.DATA_BUCKET.put.mockResolvedValue({} as any)
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(200)
    const sqls = prepareMock.mock.calls.map((c: string[]) => c[0])
    expect(sqls.some((s) => s.includes("marketplace_template_usage"))).toBe(false)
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

  it("returns 401 when not authenticated", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestDelete(makeContext({ request: new Request("https://example.com/api/drafts/draft_1", { method: "DELETE" }) }))
    expect(response.status).toBe(401)
  })

  it("returns 404 when draft not found", async () => {
    vi.mocked(permissions.ensureDraftIndexed).mockResolvedValue(null)
    const response = await onRequestDelete(makeContext({ request: new Request("https://example.com/api/drafts/draft_1", { method: "DELETE" }) }))
    expect(response.status).toBe(404)
  })

  it("returns 403 when non-owner tries to delete", async () => {
    vi.mocked(permissions.ensureDraftIndexed).mockResolvedValue("other-user")
    const response = await onRequestDelete(makeContext({ request: new Request("https://example.com/api/drafts/draft_1", { method: "DELETE" }) }))
    expect(response.status).toBe(403)
  })

  it("deletes R2 images with pagination and DB records", async () => {
    const ctx = makeContext({ request: new Request("https://example.com/api/drafts/draft_1", { method: "DELETE" }) })
    ctx.env.DATA_BUCKET.list
      .mockResolvedValueOnce({ objects: [{ key: "drafts/u1/draft_1/images/img1.png" }], cursor: "cursor1" })
      .mockResolvedValueOnce({ objects: [], cursor: undefined })
    ctx.env.DATA_BUCKET.delete.mockResolvedValue(undefined)
    const response = await onRequestDelete(ctx)
    expect(response.status).toBe(200)
    expect(ctx.env.DATA_BUCKET.delete).toHaveBeenCalled()
    expect(ctx.env.DATA_BUCKET.list).toHaveBeenCalledTimes(2)
  })

  it("returns 500 on error", async () => {
    const ctx = makeContext({ request: new Request("https://example.com/api/drafts/draft_1", { method: "DELETE" }) })
    ctx.env.DATA_BUCKET.delete.mockRejectedValue(new Error("R2 error"))
    const response = await onRequestDelete(ctx)
    expect(response.status).toBe(500)
  })
})
