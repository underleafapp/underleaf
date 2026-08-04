// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestGet, onRequestPost, onRequestDelete, onRequestOptions } from "./index"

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

import * as auth from "../../../utils/auth"
import * as rateLimit from "../../../utils/rate-limit"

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

function makeContext(overrides: Record<string, unknown> = {}) {
  const logger = mockLogger()
  const { db } = chainableDb()
  const defaultEnv: Record<string, unknown> = {
    DB: db,
  }
  const mergedEnv = overrides.env
    ? { ...defaultEnv, ...(overrides.env as Record<string, unknown>) }
    : defaultEnv
  const { env: _env, ...restOverrides } = overrides
  return {
    request: new Request("https://example.com/api/drafts/draft_1/snapshots", { method: "GET" }),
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

  it("returns snapshots list", async () => {
    const { db, allMock } = chainableDb()
    allMock.mockResolvedValue({
      results: [
        {
          id: "snap1", draft_id: "draft_1", timestamp: 1000, title: "Snapshot 1",
          block_count: 3, type: "manual", agent_session_id: null, agent_turn_index: null,
          parent_snapshot_id: null, label: null, data: "{}",
        },
      ],
    })
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.snapshots).toHaveLength(1)
    expect(body.snapshots[0].id).toBe("snap1")
    expect(body.snapshots[0].timestamp).toBe(1000000)
    expect(body.snapshots[0].blockCount).toBe(3)
  })

  it("skips corrupt snapshot rows and still returns the rest", async () => {
    const { db, allMock } = chainableDb()
    const logger = mockLogger()
    allMock.mockResolvedValue({
      results: [
        {
          id: "good", draft_id: "draft_1", timestamp: 1000, title: "Good",
          block_count: 1, type: "manual", agent_session_id: null, agent_turn_index: null,
          parent_snapshot_id: null, label: null, data: "{}",
        },
        {
          id: "corrupt", draft_id: "draft_1", timestamp: 2000, title: "Corrupt",
          block_count: 1, type: "manual", agent_session_id: null, agent_turn_index: null,
          parent_snapshot_id: null, label: null, data: "{not json",
        },
      ],
    })
    const ctx = makeContext({ env: { DB: db }, data: { logger } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.snapshots).toHaveLength(1)
    expect(body.snapshots[0].id).toBe("good")
    expect(logger.warn).toHaveBeenCalledWith("Skipping corrupt snapshot row", expect.objectContaining({ draftId: "draft_1", id: "corrupt" }))
  })

  it("returns 500 on error", async () => {
    const { db, allMock } = chainableDb()
    allMock.mockRejectedValue(new Error("DB error"))
    const ctx = makeContext({ env: { DB: db } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(500)
  })

  it("limits the snapshot list query to the max per draft", async () => {
    const { db, bindMock, allMock } = chainableDb()
    allMock.mockResolvedValue({ results: [] })
    const ctx = makeContext({ env: { DB: db } })
    await onRequestGet(ctx)
    expect(bindMock).toHaveBeenCalled()
    const args = bindMock.mock.calls[0]
    expect(args).toContain(100)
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
  })

  function makePostRequest(body: Record<string, unknown>) {
    return new Request("https://example.com/api/drafts/draft_1/snapshots", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  }

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const response = await onRequestPost(makeContext({ request: makePostRequest({ id: "s1", data: {} }) }))
    expect(response.status).toBe(429)
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestPost(makeContext({ request: makePostRequest({ id: "s1", data: {} }) }))
    expect(response.status).toBe(401)
  })

  it("returns 400 when id is missing", async () => {
    const response = await onRequestPost(makeContext({ request: makePostRequest({ data: {} }) }))
    expect(response.status).toBe(400)
  })

  it("returns 400 when data is missing", async () => {
    const response = await onRequestPost(makeContext({ request: makePostRequest({ id: "s1" }) }))
    expect(response.status).toBe(400)
  })

  it("creates a snapshot", async () => {
    const { db, runMock } = chainableDb()
    const ctx = makeContext({
      env: { DB: db },
      request: makePostRequest({ id: "snap1", data: { blocks: [] }, title: "My Snapshot", blockCount: 5, type: "manual" }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.success).toBe(true)
    expect(body.id).toBe("snap1")
  })

  it("returns 500 on error", async () => {
    const { db, runMock } = chainableDb()
    runMock.mockRejectedValue(new Error("DB error"))
    const ctx = makeContext({
      env: { DB: db },
      request: makePostRequest({ id: "s1", data: {} }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(500)
  })

  it("returns 400 when snapshot data exceeds the size limit", async () => {
    const ctx = makeContext({
      request: makePostRequest({ id: "s1", data: { blocks: [{ data: "x".repeat(2 * 1024 * 1024) }] } }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
    const body = await response.json()
    expect(body.error).toContain("limit")
  })

  it("prunes old snapshots after inserting a new one", async () => {
    const { db, runMock } = chainableDb()
    const ctx = makeContext({
      env: { DB: db },
      request: makePostRequest({ id: "snap1", data: { blocks: [] } }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    expect(runMock).toHaveBeenCalledTimes(2)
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
  })

  function makeDeleteRequest(body?: Record<string, unknown>) {
    return new Request("https://example.com/api/drafts/draft_1/snapshots", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : JSON.stringify({ id: "snap1" }),
    })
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

  it("returns 400 when snapshot id is missing", async () => {
    const response = await onRequestDelete(makeContext({
      request: new Request("https://example.com/api/drafts/draft_1/snapshots", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    }))
    expect(response.status).toBe(400)
  })

  it("deletes a snapshot", async () => {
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
