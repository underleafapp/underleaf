// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestPost } from "./upvote"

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

import { getSessionUser } from "../../../utils/auth"
import { isRateLimited } from "../../../utils/rate-limit"

function mockLogger() {
  return { info: vi.fn(), error: vi.fn(), warn: vi.fn() }
}

function chainableDb() {
  const firstMock = vi.fn().mockResolvedValue(null)
  const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
  const allMock = vi.fn().mockResolvedValue({ results: [] })
  const bindMock = vi.fn().mockReturnValue({ first: firstMock, run: runMock, all: allMock })
  const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
  const batchMock = vi.fn().mockResolvedValue([])
  return {
    db: { prepare: prepareMock, batch: batchMock } as unknown as D1Database,
    firstMock, runMock, bindMock, prepareMock, batchMock,
  }
}

function makeContext(db: D1Database, templateId = "tmpl-1") {
  return {
    request: new Request(`https://example.com/api/templates/marketplace/${templateId}/upvote`, { method: "POST" }),
    env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
    data: { logger: mockLogger() },
    params: { id: templateId },
    waitUntil: vi.fn(),
  } as any
}

describe("upvote onRequestPost", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getSessionUser).mockResolvedValue({
      user: { id: "voter-1", email: "voter@test.com", name: "Voter" },
    } as any)
    vi.mocked(isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce(null)
    const { db } = chainableDb()
    const response = await onRequestPost(makeContext(db))
    expect(response.status).toBe(401)
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(isRateLimited).mockResolvedValueOnce({ limited: true, retryAfter: 42 })
    const { db } = chainableDb()
    const response = await onRequestPost(makeContext(db))
    expect(response.status).toBe(429)
    expect(response.headers.get("Retry-After")).toBe("42")
  })

  it("rate limits by user id", async () => {
    const { db } = chainableDb()
    await onRequestPost(makeContext(db))
    expect(isRateLimited).toHaveBeenCalledWith(expect.anything(), "voter-1", 30, 60, "marketplace_upvote")
  })

  it("rate limits bursts from a Cloudflare IP", async () => {
    vi.mocked(isRateLimited)
      .mockResolvedValueOnce({ limited: false, retryAfter: null })
      .mockResolvedValueOnce({ limited: true, retryAfter: 18 })
    const { db } = chainableDb()
    const ctx = makeContext(db)
    ctx.request = new Request("https://example.com/api/templates/marketplace/tmpl-1/upvote", {
      method: "POST",
      headers: { "CF-Connecting-IP": "203.0.113.10" },
    })

    const response = await onRequestPost(ctx)
    expect(response.status).toBe(429)
    expect(response.headers.get("Retry-After")).toBe("18")
    expect(isRateLimited).toHaveBeenCalledWith(expect.anything(), "203.0.113.10", 60, 60, "marketplace_upvote_ip")
  })

  it("returns 404 when template does not exist", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue(null)

    const response = await onRequestPost(makeContext(db))
    expect(response.status).toBe(404)
  })

  it("returns 403 when the author upvotes their own template", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "author-1", email: "author@test.com", name: "Author" },
    } as any)
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue({ id: "tmpl-1", author_id: "author-1" })

    const response = await onRequestPost(makeContext(db))
    expect(response.status).toBe(403)
  })

  it("upvotes a template atomically and returns the new count", async () => {
    const { db, firstMock, prepareMock, batchMock } = chainableDb()
    firstMock
      .mockResolvedValueOnce({ id: "tmpl-1", author_id: "other" })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ upvotes: 4 })

    const response = await onRequestPost(makeContext(db))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.upvoted).toBe(true)
    expect(body.upvotes).toBe(4)

    const sqls = prepareMock.mock.calls.map((c: string[]) => c[0])
    expect(sqls.some((s) => s.includes("INSERT OR IGNORE INTO marketplace_template_upvotes"))).toBe(true)
    expect(sqls.some((s) => s.includes("upvotes = upvotes + 1"))).toBe(true)
    expect(batchMock).toHaveBeenCalledTimes(1)
    expect(batchMock.mock.calls[0][0]).toHaveLength(3)
    expect(sqls.some((s) => s.includes("INSERT INTO draft_change_events"))).toBe(true)
  })

  it("removes upvote when already upvoted and returns the decremented count", async () => {
    const { db, firstMock, prepareMock, batchMock } = chainableDb()
    firstMock
      .mockResolvedValueOnce({ id: "tmpl-1", author_id: "other" })
      .mockResolvedValueOnce({ id: "existing-upvote" })
      .mockResolvedValueOnce({ upvotes: 2 })

    const response = await onRequestPost(makeContext(db))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.upvoted).toBe(false)
    expect(body.upvotes).toBe(2)

    const sqls = prepareMock.mock.calls.map((c: string[]) => c[0])
    expect(sqls.some((s) => s.includes("DELETE FROM marketplace_template_upvotes"))).toBe(true)
    expect(sqls.some((s) => s.includes("MAX(0, upvotes - 1)"))).toBe(true)
    expect(batchMock).toHaveBeenCalledTimes(1)
    expect(batchMock.mock.calls[0][0]).toHaveLength(3)
    expect(sqls.some((s) => s.includes("INSERT INTO draft_change_events"))).toBe(true)
  })

  it("returns 400 when template id is missing", async () => {
    const { db } = chainableDb()
    const ctx = makeContext(db, "")
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
  })
})
