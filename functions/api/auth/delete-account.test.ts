// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestPost, onRequestOptions } from "./delete-account"

vi.mock("../utils/auth", () => ({
  getSessionUser: vi.fn(),
  expiredCookie: "__session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0",
}))

vi.mock("../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

vi.mock("../utils/cors", () => ({
  getCorsHeaders: vi.fn((origin?: string) => ({
    "Access-Control-Allow-Origin": origin ?? "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS, DELETE, PUT, PATCH",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  })),
  json: vi.fn((data: unknown, status = 200, headers?: Record<string, string>) => {
    return new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json", ...headers },
    })
  }),
}))

import { getSessionUser } from "../utils/auth"
import * as rateLimit from "../utils/rate-limit"

function mockChainableDb(overrides?: {
  existingUser?: { id: string; deleted_at: number | null } | null
  activeSub?: { id: string; dodo_subscription_id: string; status: string } | null
}) {
  const { existingUser = { id: "u1", deleted_at: null }, activeSub = null } = overrides || {}
  const firstMock = vi.fn()
    .mockResolvedValueOnce(existingUser)
    .mockResolvedValueOnce(activeSub)
    .mockResolvedValue(null)
  const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
  const batchMock = vi.fn().mockResolvedValue([])
  const bindMock = vi.fn().mockReturnValue({ first: firstMock, run: runMock })
  const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
  return {
    db: { prepare: prepareMock, batch: batchMock } as unknown as D1Database,
    firstMock, runMock, batchMock, bindMock, prepareMock,
  }
}

function makeContext(overrides: Record<string, unknown> = {}) {
  const { db } = mockChainableDb()
  return {
    request: new Request("https://example.com/api/auth/delete-account", { method: "POST" }),
    env: { DB: db, AGENT_SESSIONS: {} as KVNamespace },
    data: {},
    params: {},
    waitUntil: vi.fn(),
    ...overrides,
  } as any
}

describe("delete-account onRequestPost", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(429)
    expect(rateLimit.isRateLimited).toHaveBeenCalledWith(expect.any(Object), "unknown", 1, 60, "delete-account")
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce(null)
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(401)
  })

  it("returns 200 and soft-deletes user", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "User", plan: "premium" },
    } as any)

    const { db, batchMock } = mockChainableDb()
    const ctx = makeContext({ env: { DB: db, AGENT_SESSIONS: {} as KVNamespace } })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.ok).toBe(true)
    expect(batchMock).toHaveBeenCalledTimes(1)
  })

  it("cancels active subscription with Dodo on account deletion", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "User", plan: "premium" },
    } as any)

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ status: "cancelled" }), { status: 200 })
    )

    const { db, batchMock } = mockChainableDb({
      activeSub: { id: "sub_1", dodo_subscription_id: "dodo_sub_1", status: "active" },
    })
    const ctx = makeContext({
      env: {
        DB: db,
        DODO_API_KEY: "dodo_key",
        DODO_ENVIRONMENT: "test_mode",
        AGENT_SESSIONS: {} as KVNamespace,
      },
    })

    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://test.dodopayments.com/subscriptions/dodo_sub_1",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ status: "cancelled" }),
      })
    )
    expect(batchMock).toHaveBeenCalledTimes(1)
    fetchSpy.mockRestore()
  })

  it("returns 502 when Dodo cancellation fails to prevent orphaned charges", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "User", plan: "premium" },
    } as any)

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("Payment provider error", { status: 500 })
    )

    const { db, batchMock } = mockChainableDb({
      activeSub: { id: "sub_1", dodo_subscription_id: "dodo_sub_1", status: "active" },
    })
    const ctx = makeContext({
      env: {
        DB: db,
        DODO_API_KEY: "dodo_key",
        AGENT_SESSIONS: {} as KVNamespace,
      },
    })

    const response = await onRequestPost(ctx)
    expect(response.status).toBe(502)
    expect(batchMock).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })

  it("does not deactivate an account with a renewable subscription when Dodo is unavailable", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "User", plan: "premium" },
    } as any)
    const { db, batchMock } = mockChainableDb({
      activeSub: { id: "sub_1", dodo_subscription_id: "dodo_sub_1", status: "active" },
    })

    const response = await onRequestPost(makeContext({ env: { DB: db, AGENT_SESSIONS: {} as KVNamespace } }))

    expect(response.status).toBe(503)
    expect(batchMock).not.toHaveBeenCalled()
  })

  it("tolerates 404 from Dodo if subscription was already cancelled", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "User", plan: "premium" },
    } as any)

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("Not Found", { status: 404 })
    )

    const { db, batchMock } = mockChainableDb({
      activeSub: { id: "sub_1", dodo_subscription_id: "dodo_sub_1", status: "active" },
    })
    const ctx = makeContext({
      env: {
        DB: db,
        DODO_API_KEY: "dodo_key",
        AGENT_SESSIONS: {} as KVNamespace,
      },
    })

    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    expect(batchMock).toHaveBeenCalledTimes(1)
    fetchSpy.mockRestore()
  })

  it("returns 409 when account already deactivated", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "User", plan: "free" },
    } as any)

    const { db } = mockChainableDb({ existingUser: { id: "u1", deleted_at: 1000000 } })
    const ctx = makeContext({ env: { DB: db, AGENT_SESSIONS: {} as KVNamespace } })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(409)
  })

  it("sets expired cookie on response", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "u1", email: "a@b.com", name: "User", plan: "free" },
    } as any)

    const { db } = mockChainableDb()
    const ctx = makeContext({ env: { DB: db, AGENT_SESSIONS: {} as KVNamespace } })
    const response = await onRequestPost(ctx)
    const setCookie = response.headers.get("Set-Cookie")
    expect(setCookie).toContain("Max-Age=0")
  })

  it("answers OPTIONS with CORS headers", async () => {
    const response = await onRequestOptions({} as any)
    expect(response.status).toBe(200)
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*")
  })
})
