// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestPost, onRequestOptions } from "./docx"

vi.mock("../utils/auth", () => ({
  getSessionUser: vi.fn(),
}))

vi.mock("../utils/cors", () => ({
  getCorsHeaders: vi.fn(() => ({ "Access-Control-Allow-Origin": "*" })),
  corsHeaders: { "Access-Control-Allow-Origin": "*" },
}))

import { getSessionUser } from "../utils/auth"

function chainableDb() {
  const firstMock = vi.fn().mockResolvedValue(null)
  const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
  const bindMock = vi.fn().mockReturnValue({ first: firstMock, run: runMock })
  const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
  return {
    db: { prepare: prepareMock } as unknown as D1Database,
    firstMock, runMock, bindMock, prepareMock,
  }
}

function makeContext(overrides: Record<string, unknown> = {}) {
  const { db } = chainableDb()
  const defaultEnv: Record<string, unknown> = { DB: db }
  const mergedEnv = overrides.env
    ? { ...defaultEnv, ...(overrides.env as Record<string, unknown>) }
    : defaultEnv
  const { env: _env, ...restOverrides } = overrides
  return {
    request: new Request("https://example.com/api/exports/docx", { method: "POST" }),
    env: mergedEnv,
    data: {},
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

describe("onRequestPost", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getSessionUser).mockResolvedValue({
      user: { id: "u1", email: "t@t.com", name: "T", plan: "free", avatar_url: null, dodo_customer_id: null, created_at: Date.now(), updated_at: Date.now() },
      session: { id: "sess_1" },
    } as any)
  })

  it("returns allowed false when not authenticated", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null)
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.allowed).toBe(false)
    expect(body.remaining).toBe(0)
  })

  it("returns allowed false when plan has no exports", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({
      user: { id: "u1", email: "t@t.com", name: "T", plan: "unknown", avatar_url: null, dodo_customer_id: null, created_at: Date.now(), updated_at: Date.now() },
      session: { id: "sess_1" },
    } as any)
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.allowed).toBe(false)
  })

  it("returns allowed false when rate limit exceeded", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({
      user: { id: "u1", email: "t@t.com", name: "T", plan: "free", avatar_url: null, dodo_customer_id: null, created_at: Date.now(), updated_at: Date.now() },
      session: { id: "sess_1" },
    } as any)
    const { db, runMock } = chainableDb()
    runMock.mockResolvedValue({ meta: { changes: 0 } })
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.allowed).toBe(false)
    expect(body.remaining).toBe(0)
  })

  it("allows export and increments count for free plan", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({
      user: { id: "u1", email: "t@t.com", name: "T", plan: "free", avatar_url: null, dodo_customer_id: null, created_at: Date.now(), updated_at: Date.now() },
      session: { id: "sess_1" },
    } as any)
    const { db, firstMock, runMock } = chainableDb()
    firstMock.mockResolvedValue(null)
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.allowed).toBe(true)
    expect(body.remaining).toBe(49)
    expect(runMock).toHaveBeenCalled()
  })

  it("allows export for premium plan with higher limit", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({
      user: { id: "u2", email: "p@t.com", name: "P", plan: "premium", avatar_url: null, dodo_customer_id: null, created_at: Date.now(), updated_at: Date.now() },
      session: { id: "sess_2" },
    } as any)
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue(null)
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestPost(ctx)
    const body = await response.json()
    expect(body.allowed).toBe(true)
    expect(body.remaining).toBe(199)
  })

  it("uses valid ISO 8601 week format in database query", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({
      user: { id: "u1", email: "t@t.com", name: "T", plan: "free", avatar_url: null, dodo_customer_id: null, created_at: Date.now(), updated_at: Date.now() },
      session: { id: "sess_1" },
    } as any)
    const { db, bindMock } = chainableDb()
    const ctx = makeContext({ env: { DB: db } })
    await onRequestPost(ctx)
    expect(bindMock).toHaveBeenCalledWith(
      "u1",
      expect.stringMatching(/^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/),
      expect.any(Number),
      expect.any(Number),
      50,
    )
  })
})
