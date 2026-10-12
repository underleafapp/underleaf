// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestGet, onRequestPost, onRequestOptions } from "./index"

vi.mock("../../utils/auth", () => ({
  getSessionUser: vi.fn(),
}))

vi.mock("../../utils/cors", () => ({
  getCorsHeaders: vi.fn(() => ({ "Access-Control-Allow-Origin": "*" })),
  json: vi.fn((data: unknown, status = 200, headers?: Record<string, string>) => {
    return new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json", ...headers },
    })
  }),
}))

vi.mock("../../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

import * as auth from "../../utils/auth"
import * as rateLimit from "../../utils/rate-limit"

function mockLogger() {
  return { info: vi.fn(), error: vi.fn(), warn: vi.fn() }
}

function chainableDb() {
  const allMock = vi.fn().mockResolvedValue({ results: [] })
  const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
  const firstMock = vi.fn().mockResolvedValue(null)
  const bindMock = vi.fn().mockReturnValue({ all: allMock, run: runMock, first: firstMock })
  const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
  const batchMock = vi.fn(async (statements: unknown[]) => statements.map((_, index) => ({
    results: [],
    meta: { changes: index === 0 ? 1 : 0 },
  })))
  return {
    db: { prepare: prepareMock, batch: batchMock } as unknown as D1Database,
    allMock, runMock, firstMock, bindMock, prepareMock,
    batchMock,
  }
}

describe("marketplace/index onRequestGet", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  })

  it("returns empty templates list", async () => {
    const { db } = chainableDb()
    const ctx = {
      request: new Request("https://example.com/api/templates/marketplace"),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
      data: { logger: mockLogger() },
      params: {},
      waitUntil: vi.fn(),
    } as any

    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.templates).toEqual([])
    expect(body.nextCursor).toBeNull()
  })

  it("returns templates when results exist", async () => {
    const { db, allMock } = chainableDb()
    allMock.mockResolvedValue({
      results: [
        { id: "tmpl-1", name: "Template 1", upvotes: 10, created_at: 1000, usage_count: 5, featured: 0, category: "report" },
      ],
    })

    const ctx = {
      request: new Request("https://example.com/api/templates/marketplace"),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
      data: { logger: mockLogger() },
      params: {},
      waitUntil: vi.fn(),
    } as any

    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.templates).toHaveLength(1)
    expect(body.templates[0].name).toBe("Template 1")
  })

  it("applies category filter", async () => {
    const { db, allMock, prepareMock } = chainableDb()
    allMock.mockResolvedValue({ results: [] })

    const ctx = {
      request: new Request("https://example.com/api/templates/marketplace?category=report"),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
      data: { logger: mockLogger() },
      params: {},
      waitUntil: vi.fn(),
    } as any

    await onRequestGet(ctx)
    const sql = prepareMock.mock.calls[0][0] as string
    expect(sql).toContain("category = ?")
  })

  it("applies search filter", async () => {
    const { db, allMock, prepareMock } = chainableDb()
    allMock.mockResolvedValue({ results: [] })

    const ctx = {
      request: new Request("https://example.com/api/templates/marketplace?search=latex"),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
      data: { logger: mockLogger() },
      params: {},
      waitUntil: vi.fn(),
    } as any

    await onRequestGet(ctx)
    const sql = prepareMock.mock.calls[0][0] as string
    expect(sql).toContain("LIKE ?")
  })

  it("returns error for invalid cursor", async () => {
    const { db } = chainableDb()
    const ctx = {
      request: new Request("https://example.com/api/templates/marketplace?cursor=invalid-base64!"),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
      data: { logger: mockLogger() },
      params: {},
      waitUntil: vi.fn(),
    } as any

    const response = await onRequestGet(ctx)
    expect(response.status).toBe(400)
  })

  it("falls back to the default limit for garbage limit params", async () => {
    const { db, allMock, bindMock } = chainableDb()
    allMock.mockResolvedValue({ results: [] })

    const ctx = {
      request: new Request("https://example.com/api/templates/marketplace?limit=abc"),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
      data: { logger: mockLogger() },
      params: {},
      waitUntil: vi.fn(),
    } as any

    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    expect(bindMock).toHaveBeenCalled()
    // Default limit (20) is bound as limit + 1
    expect(bindMock.mock.calls[0]).toContain(21)
  })

  it("applies different sort orders", async () => {
    const { db, allMock, prepareMock } = chainableDb()
    allMock.mockResolvedValue({ results: [] })

    const sorts = [
      { param: "top", expect: "pow(" },
      { param: "newest", expect: "created_at DESC" },
      { param: "name", expect: "name ASC" },
      { param: "usage", expect: "usage_count DESC" },
      { param: "upvotes", expect: "upvotes DESC" },
      { param: "unknown", expect: "pow(" },
    ]

    for (const s of sorts) {
      prepareMock.mockClear()
      const ctx = {
        request: new Request(`https://example.com/api/templates/marketplace?sort=${s.param}`),
        env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
        data: { logger: mockLogger() },
        params: {},
        waitUntil: vi.fn(),
      } as any
      await onRequestGet(ctx)
      const sql = prepareMock.mock.calls[0][0] as string
      expect(sql).toContain(s.expect)
    }
  })

  it("defaults to the top score sort", async () => {
    const { db, allMock, prepareMock } = chainableDb()
    allMock.mockResolvedValue({ results: [] })

    const ctx = {
      request: new Request("https://example.com/api/templates/marketplace"),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
      data: { logger: mockLogger() },
      params: {},
      waitUntil: vi.fn(),
    } as any

    await onRequestGet(ctx)
    const sql = prepareMock.mock.calls[0][0] as string
    expect(sql).toContain("pow(")
    expect(sql).toContain("AS score")
    expect(sql).toContain("featured DESC")
  })

  it("applies a top-score keyset cursor", async () => {
    const { db, allMock, prepareMock, bindMock } = chainableDb()
    allMock.mockResolvedValue({ results: [] })

    const cursor = btoa(JSON.stringify({ id: "tmpl-5", value: 1.75 }))
    const ctx = {
      request: new Request(`https://example.com/api/templates/marketplace?sort=top&cursor=${cursor}`),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
      data: { logger: mockLogger() },
      params: {},
      waitUntil: vi.fn(),
    } as any

    await onRequestGet(ctx)
    const sql = prepareMock.mock.calls[0][0] as string
    expect(sql).toContain("AND (")
    expect(bindMock.mock.calls[0].slice(0, 3)).toEqual([1.75, 1.75, "tmpl-5"])
  })

  it("includes featured state in new cursors and compares it first", async () => {
    const { db, allMock, prepareMock, bindMock } = chainableDb()
    allMock.mockResolvedValue({
      results: [
        { id: "tmpl-1", name: "Alpha", featured: 1 },
        { id: "tmpl-2", name: "Beta", featured: 0 },
      ],
    })
    const first = await onRequestGet({
      request: new Request("https://example.com/api/templates/marketplace?sort=name&limit=1"),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
      data: { logger: mockLogger() }, params: {}, waitUntil: vi.fn(),
    } as any)
    const firstBody = await first.json() as { nextCursor: string }
    expect(JSON.parse(atob(firstBody.nextCursor))).toMatchObject({ id: "tmpl-1", value: "Alpha", featured: 1 })

    prepareMock.mockClear()
    bindMock.mockClear()
    await onRequestGet({
      request: new Request(`https://example.com/api/templates/marketplace?sort=name&cursor=${encodeURIComponent(firstBody.nextCursor)}`),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
      data: { logger: mockLogger() }, params: {}, waitUntil: vi.fn(),
    } as any)
    const sql = prepareMock.mock.calls[0][0] as string
    expect(sql).toContain("featured < ?")
    expect(sql).toContain("name > ?")
    expect(bindMock.mock.calls[0].slice(0, 5)).toEqual([1, 1, "Alpha", "Alpha", "tmpl-1"])
  })

  it("uses an ascending value comparator for legacy name cursors", async () => {
    const { db, allMock, prepareMock, bindMock } = chainableDb()
    allMock.mockResolvedValue({ results: [] })
    const cursor = btoa(JSON.stringify({ id: "tmpl-5", value: "Alpha" }))
    await onRequestGet({
      request: new Request(`https://example.com/api/templates/marketplace?sort=name&cursor=${cursor}`),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
      data: { logger: mockLogger() }, params: {}, waitUntil: vi.fn(),
    } as any)
    expect(prepareMock.mock.calls[0][0]).toContain("name > ?")
    expect(bindMock.mock.calls[0].slice(0, 3)).toEqual(["Alpha", "Alpha", "tmpl-5"])
  })

  it("returns a score cursor for the top sort when more results exist", async () => {
    const { db, allMock } = chainableDb()
    allMock.mockResolvedValue({
      results: [
        { id: "tmpl-1", score: 5.5 },
        { id: "tmpl-2", score: 4.25 },
      ],
    })

    const ctx = {
      request: new Request("https://example.com/api/templates/marketplace?limit=1"),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
      data: { logger: mockLogger() },
      params: {},
      waitUntil: vi.fn(),
    } as any

    const response = await onRequestGet(ctx)
    const body = await response.json()
    expect(body.templates).toHaveLength(1)
    expect(body.nextCursor).not.toBeNull()
    const decoded = JSON.parse(atob(body.nextCursor)) as { id: string; value: number }
    expect(decoded).toEqual({ id: "tmpl-1", value: 5.5, featured: 0 })
  })

  it("attaches hasUpvoted for the signed-in user", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "U", plan: "free" },
    } as any)
    const { db, allMock } = chainableDb()
    allMock
      .mockResolvedValueOnce({
        results: [{ id: "tmpl-1", name: "T", upvotes: 2, score: 1 }],
      })
      .mockResolvedValueOnce({ results: [{ template_id: "tmpl-1" }] })

    const ctx = {
      request: new Request("https://example.com/api/templates/marketplace"),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
      data: { logger: mockLogger() },
      params: {},
      waitUntil: vi.fn(),
    } as any

    const response = await onRequestGet(ctx)
    const body = await response.json()
    expect(body.templates[0].hasUpvoted).toBe(true)
  })

  it("omits hasUpvoted for anonymous visitors", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValueOnce(null)
    const { db, allMock } = chainableDb()
    allMock.mockResolvedValueOnce({
      results: [{ id: "tmpl-1", name: "T", upvotes: 2, score: 1 }],
    })

    const ctx = {
      request: new Request("https://example.com/api/templates/marketplace"),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
      data: { logger: mockLogger() },
      params: {},
      waitUntil: vi.fn(),
    } as any

    const response = await onRequestGet(ctx)
    const body = await response.json()
    expect(body.templates[0].hasUpvoted).toBeUndefined()
  })
})

describe("marketplace/index onRequestPost", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValueOnce(null)
    const ctx = {
      request: new Request("https://example.com/api/templates/marketplace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: "t1", name: "Test" }),
      }),
      env: { DB: { prepare: vi.fn() } as unknown as D1Database, AGENT_SESSIONS: {} as KVNamespace },
      data: { logger: mockLogger() },
      params: {},
      waitUntil: vi.fn(),
    } as any

    const response = await onRequestPost(ctx)
    expect(response.status).toBe(401)
  })

  it("returns 403 when user is not premium", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "Free User", plan: "free", whitelisted: 0 },
    } as any)
    const ctx = {
      request: new Request("https://example.com/api/templates/marketplace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: "t1", name: "Test" }),
      }),
      env: { DB: { prepare: vi.fn() } as unknown as D1Database, AGENT_SESSIONS: {} as KVNamespace },
      data: { logger: mockLogger() },
      params: {},
      waitUntil: vi.fn(),
    } as any

    const response = await onRequestPost(ctx)
    expect(response.status).toBe(403)
  })

  it("returns 400 when required fields missing", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "Premium User", plan: "premium" },
    } as any)
    const ctx = {
      request: new Request("https://example.com/api/templates/marketplace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description: "No id or name" }),
      }),
      env: { DB: { prepare: vi.fn() } as unknown as D1Database, AGENT_SESSIONS: {} as KVNamespace },
      data: { logger: mockLogger() },
      params: {},
      waitUntil: vi.fn(),
    } as any

    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
  })

  it("returns 400 for malformed JSON or non-string publish identifiers", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u1", email: "a@b.com", name: "Premium User", plan: "premium" },
    } as any)
    const base = { env: { DB: { prepare: vi.fn() } as unknown as D1Database, AGENT_SESSIONS: {} as KVNamespace }, data: { logger: mockLogger() }, params: {}, waitUntil: vi.fn() }
    const malformed = await onRequestPost({
      ...base,
      request: new Request("https://example.com/api/templates/marketplace", { method: "POST", body: "{" }),
    } as any)
    expect(malformed.status).toBe(400)
    const wrongId = await onRequestPost({
      ...base,
      request: new Request("https://example.com/api/templates/marketplace", { method: "POST", body: JSON.stringify({ id: { nested: true }, name: "Bad", content: [] }) }),
    } as any)
    expect(wrongId.status).toBe(400)
  })

  it("creates template for premium user", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "Premium User", plan: "premium", avatar_url: "https://avatars.com/u1" },
    } as any)

    const { db, batchMock, prepareMock } = chainableDb()

    const ctx = {
      request: new Request("https://example.com/api/templates/marketplace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: "my-template",
          name: "My Template",
          description: "A great template",
          category: "report",
          content: [],
          tags: ["academic", "report"],
        }),
      }),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
      data: { logger: mockLogger() },
      params: {},
      waitUntil: vi.fn(),
    } as any

    const response = await onRequestPost(ctx)
    expect(response.status).toBe(201)
    expect(batchMock).toHaveBeenCalledOnce()
    expect(batchMock.mock.calls[0][0]).toHaveLength(2)
    expect(prepareMock.mock.calls.some(([query]) => String(query).includes("INSERT INTO marketplace_templates"))).toBe(true)
  })

  it("rejects a publish whose content exceeds the size limit", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "Premium User", plan: "premium" },
    } as any)
    const ctx = {
      request: new Request("https://example.com/api/templates/marketplace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: "huge",
          name: "Huge",
          content: [{ id: "oversized", type: "p", children: [{ text: "x".repeat(2.5 * 1024 * 1024) }] }],
        }),
      }),
      env: { DB: { prepare: vi.fn() } as unknown as D1Database, AGENT_SESSIONS: {} as KVNamespace },
      data: { logger: mockLogger() },
      params: {},
      waitUntil: vi.fn(),
    } as any

    const response = await onRequestPost(ctx)
    expect(response.status).toBe(413)
    const body = await response.json()
    expect(body.error).toContain("too large")
  })
})
