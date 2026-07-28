// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestPost, onRequestDelete, onRequestOptions } from "./lock"

vi.mock("../../../../utils/auth", () => ({
  getSessionUser: vi.fn(),
}))

vi.mock("../../../../utils/cors", () => ({
  getCorsHeaders: vi.fn(() => ({ "Access-Control-Allow-Origin": "*" })),
  json: vi.fn((data: unknown, status = 200, headers?: Record<string, string>) => {
    return new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json", ...headers },
    })
  }),
}))

vi.mock("../../../../utils/permissions", () => ({
  ensureDraftIndexed: vi.fn(),
  requireDraftAccess: vi.fn(),
}))

vi.mock("../../../../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

import * as auth from "../../../../utils/auth"
import * as permissions from "../../../../utils/permissions"
import * as rateLimit from "../../../../utils/rate-limit"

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
    firstMock, runMock, allMock, bindMock, prepareMock,
  }
}

function makeKvMock() {
  return { get: vi.fn(), put: vi.fn(), delete: vi.fn(), list: vi.fn() }
}

function makeLockRequest(blockId: string, extraHeaders: Record<string, string> = {}) {
  return new Request(`https://example.com/api/drafts/draft_1/blocks/${blockId}/lock`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...extraHeaders },
  })
}

function makeDeleteLockRequest(blockId: string, extraHeaders: Record<string, string> = {}) {
  return new Request(`https://example.com/api/drafts/draft_1/blocks/${blockId}/lock`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json", ...extraHeaders },
  })
}

function makeContext(overrides: Record<string, unknown> = {}) {
  const logger = mockLogger()
  const { db } = chainableDb()
  const kv = makeKvMock()
  const defaultEnv: Record<string, unknown> = {
    DB: db,
    AGENT_SESSIONS: kv as unknown as KVNamespace,
    RELEASES_BUCKET: { get: vi.fn(), put: vi.fn(), delete: vi.fn(), list: vi.fn() } as unknown as R2Bucket,
  }
  const mergedEnv = overrides.env
    ? { ...defaultEnv, ...(overrides.env as Record<string, unknown>) }
    : defaultEnv
  const { env: _env, ...restOverrides } = overrides
  return {
    request: makeLockRequest("b1"),
    env: mergedEnv,
    data: { logger },
    params: { id: "draft_1", blockId: "b1" },
    waitUntil: vi.fn(),
    ...restOverrides,
  } as any
}

function validUser() {
  return {
    user: { id: "u1", email: "t@t.com", name: "T", plan: "free", avatar_url: null, dodo_customer_id: null, created_at: Date.now(), updated_at: Date.now() },
    session: { id: "sess_1" },
  } as any
}

function lockData(userId: string, userName: string, userEmail: string, expiresAt: number) {
  return { userId, userName, userEmail, acquiredAt: Date.now(), expiresAt }
}

function makeLocks(blocks: Record<string, { userId: string; userName?: string; userEmail?: string }>) {
  const now = Date.now()
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(blocks).map(([blockId, u]) => [
        blockId,
        lockData(u.userId, u.userName ?? "Unknown", u.userEmail ?? `${u.userId}@example.com`, now + 60000),
      ])
    )
  )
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
    vi.mocked(auth.getSessionUser).mockResolvedValue(validUser())
    vi.mocked(permissions.ensureDraftIndexed).mockResolvedValue("u1")
    vi.mocked(permissions.requireDraftAccess).mockResolvedValue({ allowed: true, access: "owner", ownerId: "u1" })
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(429)
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(401)
  })

  it("returns 401 when x-user-id not provided and no session", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const ctx = makeContext()
    ctx.request = makeLockRequest("b1")
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(401)
  })

  it("uses x-user-id and x-user-name headers when no session", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const ctx = makeContext()
    ctx.request = makeLockRequest("b1", {
      "x-user-id": "u_api",
      "x-user-name": "API User",
      "x-user-email": "api@example.com",
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.success).toBe(true)
    const parsed = JSON.parse(ctx.env.AGENT_SESSIONS.put.mock.calls[0][1])
    expect(parsed.b1.userId).toBe("u_api")
    expect(parsed.b1.userName).toBe("API User")
    expect(parsed.b1.userEmail).toBe("api@example.com")
  })

  it("returns 400 when draft id is missing", async () => {
    const response = await onRequestPost(makeContext({ params: { blockId: "b1" } }))
    expect(response.status).toBe(400)
  })

  it("returns 400 when block id is missing", async () => {
    const response = await onRequestPost(makeContext({ params: { id: "draft_1" } }))
    expect(response.status).toBe(400)
  })

  it("returns 404 when draft is not found", async () => {
    vi.mocked(permissions.ensureDraftIndexed).mockResolvedValue(null)
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(404)
  })

  it("returns 403 when user does not have edit permission", async () => {
    vi.mocked(permissions.requireDraftAccess).mockResolvedValue({ allowed: false, access: "view" })
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(403)
  })

  it("returns 409 when block is locked by another user", async () => {
    const ctx = makeContext()
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue(makeLocks({ b1: { userId: "u2" } }))
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(409)
    const body = await response.json()
    expect(body.error).toBe("Block is locked")
    expect(body.lockedBy.id).toBe("u2")
  })

  it("acquires lock when no existing KV data", async () => {
    const ctx = makeContext()
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue(null)
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.success).toBe(true)
    expect(ctx.env.AGENT_SESSIONS.put).toHaveBeenCalledOnce()
    const [key, value, options] = ctx.env.AGENT_SESSIONS.put.mock.calls[0]
    expect(key).toBe("block_locks:draft_1")
    expect(options.expirationTtl).toBe(120)
    const parsed = JSON.parse(value)
    expect(parsed.b1.userId).toBe("u1")
  })

  it("renews lock when same user already owns it", async () => {
    const ctx = makeContext()
    const now = Date.now()
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue(JSON.stringify({
      b1: { userId: "u1", userName: "T", userEmail: "t@t.com", acquiredAt: now - 10000, expiresAt: now - 5000 },
    }))
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    expect(ctx.env.AGENT_SESSIONS.put).toHaveBeenCalledOnce()
    const parsed = JSON.parse(ctx.env.AGENT_SESSIONS.put.mock.calls[0][1])
    expect(parsed.b1.expiresAt).toBeGreaterThan(now)
    expect(parsed.b1.acquiredAt).toBeGreaterThanOrEqual(now)
  })

  it("acquires lock when other locks exist in KV but not for this block", async () => {
    const ctx = makeContext()
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue(makeLocks({ b2: { userId: "u2" } }))
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const parsed = JSON.parse(ctx.env.AGENT_SESSIONS.put.mock.calls[0][1])
    expect(parsed.b2.userId).toBe("u2")
    expect(parsed.b1.userId).toBe("u1")
  })

  it("handles corrupt KV JSON gracefully and still acquires the lock", async () => {
    const ctx = makeContext()
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue("not valid json")
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    expect(ctx.data.logger.warn).toHaveBeenCalled()
    const parsed = JSON.parse(ctx.env.AGENT_SESSIONS.put.mock.calls[0][1])
    expect(parsed.b1.userId).toBe("u1")
  })

  it("returns 500 on KV error", async () => {
    const ctx = makeContext()
    ctx.env.AGENT_SESSIONS.get.mockRejectedValue(new Error("KV connection failed"))
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(500)
  })
})

describe("onRequestDelete", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth.getSessionUser).mockResolvedValue(validUser())
    vi.mocked(permissions.requireDraftAccess).mockResolvedValue({ allowed: true, access: "owner", ownerId: "u1" })
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestDelete(makeContext({ request: makeDeleteLockRequest("b1") }))
    expect(response.status).toBe(401)
  })

  it("returns 400 when draft id is missing", async () => {
    const ctx = makeContext({
      request: makeDeleteLockRequest("b1"),
      params: { blockId: "b1" },
    })
    const response = await onRequestDelete(ctx)
    expect(response.status).toBe(400)
  })

  it("returns 400 when block id is missing", async () => {
    const ctx = makeContext({
      request: makeDeleteLockRequest("b1"),
      params: { id: "draft_1" },
    })
    const response = await onRequestDelete(ctx)
    expect(response.status).toBe(400)
  })

  it("returns 200 when no lock in KV", async () => {
    const ctx = makeContext({ request: makeDeleteLockRequest("b1") })
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue(null)
    const response = await onRequestDelete(ctx)
    expect(response.status).toBe(200)
    expect(ctx.env.AGENT_SESSIONS.put).not.toHaveBeenCalled()
    expect(ctx.env.AGENT_SESSIONS.delete).not.toHaveBeenCalled()
  })

  it("releases own lock and deletes KV key when no locks remain", async () => {
    const ctx = makeContext({ request: makeDeleteLockRequest("b1") })
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue(makeLocks({ b1: { userId: "u1" } }))
    const response = await onRequestDelete(ctx)
    expect(response.status).toBe(200)
    expect(ctx.env.AGENT_SESSIONS.delete).toHaveBeenCalledWith("block_locks:draft_1")
    expect(ctx.env.AGENT_SESSIONS.put).not.toHaveBeenCalled()
  })

  it("releases own lock and updates KV when other locks remain", async () => {
    const ctx = makeContext({ request: makeDeleteLockRequest("b1") })
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue(makeLocks({
      b1: { userId: "u1" },
      b2: { userId: "u2" },
    }))
    const response = await onRequestDelete(ctx)
    expect(response.status).toBe(200)
    expect(ctx.env.AGENT_SESSIONS.delete).not.toHaveBeenCalled()
    expect(ctx.env.AGENT_SESSIONS.put).toHaveBeenCalledOnce()
    const parsed = JSON.parse(ctx.env.AGENT_SESSIONS.put.mock.calls[0][1])
    expect(parsed.b1).toBeUndefined()
    expect(parsed.b2).toBeDefined()
  })

  it("returns 403 when releasing another user's lock without edit permission", async () => {
    vi.mocked(permissions.requireDraftAccess).mockResolvedValue({ allowed: false, access: "view" })
    const ctx = makeContext({ request: makeDeleteLockRequest("b1") })
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue(makeLocks({ b1: { userId: "u2" } }))
    const response = await onRequestDelete(ctx)
    expect(response.status).toBe(403)
    expect(ctx.env.AGENT_SESSIONS.put).not.toHaveBeenCalled()
    expect(ctx.env.AGENT_SESSIONS.delete).not.toHaveBeenCalled()
  })

  it("releases another user's lock when current user has edit access", async () => {
    const ctx = makeContext({ request: makeDeleteLockRequest("b1") })
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue(makeLocks({ b1: { userId: "u2" } }))
    const response = await onRequestDelete(ctx)
    expect(response.status).toBe(200)
    expect(ctx.env.AGENT_SESSIONS.delete).toHaveBeenCalledWith("block_locks:draft_1")
  })

  it("handles corrupt KV JSON gracefully", async () => {
    const ctx = makeContext({ request: makeDeleteLockRequest("b1") })
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue("not valid json")
    const response = await onRequestDelete(ctx)
    expect(response.status).toBe(200)
    expect(ctx.data.logger.warn).toHaveBeenCalled()
    expect(ctx.env.AGENT_SESSIONS.delete).toHaveBeenCalledWith("block_locks:draft_1")
  })

  it("returns 500 on KV error", async () => {
    const ctx = makeContext({ request: makeDeleteLockRequest("b1") })
    ctx.env.AGENT_SESSIONS.get.mockRejectedValue(new Error("KV error"))
    const response = await onRequestDelete(ctx)
    expect(response.status).toBe(500)
  })
})
