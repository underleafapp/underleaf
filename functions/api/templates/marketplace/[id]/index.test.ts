// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestGet, onRequestPut, onRequestDelete, onRequestOptions } from "./index"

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

import * as auth from "../../../utils/auth"

function mockLogger() {
  return { info: vi.fn(), error: vi.fn(), warn: vi.fn() }
}

function templateRow(authorId = "u1") {
  return {
    id: "tmpl-1",
    name: "Existing",
    description: "",
    category: "custom",
    icon: null,
    content: "[]",
    pdf_defaults: null,
    variables: "[]",
    style_defaults: null,
    preamble: null,
    tags: "[]",
    featured: 0,
    usage_count: 0,
    upvotes: 0,
    author_id: authorId,
    author_name: "A",
    author_avatar: null,
    created_at: 1,
    updated_at: 1,
  }
}

function chainableDb() {
  const firstMock = vi.fn().mockResolvedValue(null)
  const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
  const bindMock = vi.fn().mockReturnValue({ first: firstMock, run: runMock })
  const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
  const batchMock = vi.fn(async (statements: unknown[]) => statements.map((_, index) => ({
    results: [],
    meta: { changes: index === 0 ? 1 : 0 },
  })))
  return {
    db: { prepare: prepareMock, batch: batchMock } as unknown as D1Database,
    firstMock, runMock, prepareMock, batchMock,
  }
}

function makeContext(overrides: Record<string, unknown> = {}, db?: D1Database) {
  const { db: defaultDb } = chainableDb()
  const request = new Request("https://example.com/api/templates/marketplace/tmpl-1", {
    method: (overrides.method as string) ?? "GET",
    ...(overrides.body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(overrides.body) } : {}),
  })
  return {
    request,
    env: { DB: db ?? defaultDb, AGENT_SESSIONS: {} as KVNamespace },
    data: { logger: mockLogger() },
    params: { id: "tmpl-1" },
    waitUntil: vi.fn(),
  } as any
}

describe("marketplace/[id] onRequestGet", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u1", plan: "premium", email: "a@b.com", name: "A" },
    } as any)
  })

  it("returns 400 when id missing", async () => {
    const ctx = makeContext({})
    ctx.params = { id: "" }
    const res = await onRequestGet(ctx)
    expect(res.status).toBe(400)
  })

  it("returns 404 when template not found", async () => {
    const ctx = makeContext({})
    ctx.env.DB.prepare().bind().first.mockResolvedValue(null)
    const res = await onRequestGet(ctx)
    expect(res.status).toBe(404)
  })

  it("returns template with hasUpvoted=false for anonymous", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const ctx = makeContext({})
    ctx.env.DB.prepare().bind().first.mockResolvedValue({ id: "tmpl-1", name: "T" })
    const res = await onRequestGet(ctx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.template.name).toBe("T")
    expect(body.hasUpvoted).toBe(false)
  })

  it("returns hasUpvoted=true when the user has upvoted", async () => {
    const ctx = makeContext({})
    ctx.env.DB.prepare().bind().first
      .mockResolvedValueOnce({ id: "tmpl-1", name: "T" })
      .mockResolvedValueOnce({ id: "upvote-1" })
    const res = await onRequestGet(ctx)
    const body = await res.json()
    expect(body.hasUpvoted).toBe(true)
  })

  it("returns 500 on error", async () => {
    const ctx = makeContext({})
    ctx.env.DB.prepare().bind().first.mockRejectedValue(new Error("DB error"))
    const res = await onRequestGet(ctx)
    expect(res.status).toBe(500)
  })
})

describe("marketplace/[id] onRequestPut", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u1", plan: "premium", email: "a@b.com", name: "A" },
    } as any)
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValueOnce(null)
    const res = await onRequestPut(makeContext({ method: "PUT", body: { name: "X" } }))
    expect(res.status).toBe(401)
  })

  it("returns 404 when template does not exist", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue(null)
    const res = await onRequestPut(makeContext({ method: "PUT", body: { name: "X" } }, db))
    expect(res.status).toBe(404)
  })

  it("returns 403 when editing another user's template", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue({ author_id: "other-user" })
    const res = await onRequestPut(makeContext({ method: "PUT", body: { name: "X" } }, db))
    expect(res.status).toBe(403)
  })

  it("updates own template", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue(templateRow())
    const res = await onRequestPut(makeContext({ method: "PUT", body: { name: "New", description: "d", category: "report", content: [] } }, db))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
  })

  it("returns 500 on error", async () => {
    const { db, firstMock, batchMock } = chainableDb()
    firstMock.mockResolvedValue(templateRow())
    batchMock.mockRejectedValue(new Error("DB error"))
    const res = await onRequestPut(makeContext({ method: "PUT", body: { name: "X", content: [] } }, db))
    expect(res.status).toBe(500)
  })
})

describe("marketplace/[id] onRequestDelete", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u1", plan: "premium", email: "a@b.com", name: "A" },
    } as any)
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValueOnce(null)
    const res = await onRequestDelete(makeContext({ method: "DELETE" }))
    expect(res.status).toBe(401)
  })

  it("returns 404 when template does not exist", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue(null)
    const res = await onRequestDelete(makeContext({ method: "DELETE" }, db))
    expect(res.status).toBe(404)
  })

  it("returns 403 when deleting another user's template", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue({ author_id: "other-user" })
    const res = await onRequestDelete(makeContext({ method: "DELETE" }, db))
    expect(res.status).toBe(403)
  })

  it("deletes own template and its upvotes", async () => {
    const { db, firstMock, batchMock, prepareMock } = chainableDb()
    firstMock.mockResolvedValue(templateRow())
    const res = await onRequestDelete(makeContext({ method: "DELETE" }, db))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(batchMock).toHaveBeenCalledOnce()
    expect(batchMock.mock.calls[0][0]).toHaveLength(3)
    const queries = prepareMock.mock.calls.map(([query]) => String(query))
    expect(queries.some((query) => query.includes("DELETE FROM marketplace_templates"))).toBe(true)
    expect(queries.some((query) => query.includes("DELETE FROM marketplace_template_upvotes"))).toBe(true)
  })
})

describe("onRequestOptions", () => {
  it("returns CORS headers", async () => {
    const res = await onRequestOptions(makeContext({}))
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*")
  })
})
