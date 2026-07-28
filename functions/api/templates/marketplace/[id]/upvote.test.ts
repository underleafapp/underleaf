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

import { getSessionUser } from "../../../utils/auth"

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

describe("upvote onRequestPost", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getSessionUser).mockResolvedValue({
      user: { id: "voter-1", email: "voter@test.com", name: "Voter" },
    } as any)
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce(null)
    const { db } = chainableDb()
    const ctx = {
      request: new Request("https://example.com/api/templates/marketplace/tmpl-1/upvote", { method: "POST" }),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
      data: { logger: mockLogger() },
      params: { id: "tmpl-1" },
      waitUntil: vi.fn(),
    } as any

    const response = await onRequestPost(ctx)
    expect(response.status).toBe(401)
  })

  it("returns 404 when template does not exist", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue(null)

    const ctx = {
      request: new Request("https://example.com/api/templates/marketplace/tmpl-1/upvote", { method: "POST" }),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
      data: { logger: mockLogger() },
      params: { id: "tmpl-1" },
      waitUntil: vi.fn(),
    } as any

    const response = await onRequestPost(ctx)
    expect(response.status).toBe(404)
  })

  it("upvotes a template", async () => {
    const { db, firstMock } = chainableDb()
    firstMock
      .mockResolvedValueOnce({ id: "tmpl-1" })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ upvotes: 1 })

    const ctx = {
      request: new Request("https://example.com/api/templates/marketplace/tmpl-1/upvote", { method: "POST" }),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
      data: { logger: mockLogger() },
      params: { id: "tmpl-1" },
      waitUntil: vi.fn(),
    } as any

    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.upvoted).toBe(true)
    expect(body.upvotes).toBe(1)
  })

  it("removes upvote when already upvoted", async () => {
    const { db, firstMock } = chainableDb()
    firstMock
      .mockResolvedValueOnce({ id: "tmpl-1" })
      .mockResolvedValueOnce({ id: "existing-upvote" })

    const ctx = {
      request: new Request("https://example.com/api/templates/marketplace/tmpl-1/upvote", { method: "POST" }),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
      data: { logger: mockLogger() },
      params: { id: "tmpl-1" },
      waitUntil: vi.fn(),
    } as any

    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.upvoted).toBe(false)
  })

  it("returns 400 when template id is missing", async () => {
    const { db } = chainableDb()
    const ctx = {
      request: new Request("https://example.com/api/templates/marketplace//upvote", { method: "POST" }),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
      data: { logger: mockLogger() },
      params: { id: "" },
      waitUntil: vi.fn(),
    } as any

    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
  })
})
