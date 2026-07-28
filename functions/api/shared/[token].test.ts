// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestGet } from "./[token]"

vi.mock("../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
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

import * as rateLimit from "../utils/rate-limit"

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

describe("shared/[token] onRequestGet", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 5 })
    const { db } = chainableDb()
    const ctx = {
      request: new Request("https://example.com/api/shared/tok-123"),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace, RELEASES_BUCKET: {} as R2Bucket },
      data: {},
      params: { token: "tok-123" },
      waitUntil: vi.fn(),
    } as any
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(429)
  })

  it("returns 400 when token is missing", async () => {
    const { db } = chainableDb()
    const ctx = {
      request: new Request("https://example.com/api/shared/"),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace, RELEASES_BUCKET: {} as R2Bucket },
      data: {},
      params: { token: "" },
      waitUntil: vi.fn(),
    } as any
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(400)
  })

  it("returns 404 when share link not found", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue(null)
    const ctx = {
      request: new Request("https://example.com/api/shared/invalid-token"),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace, RELEASES_BUCKET: {} as R2Bucket },
      data: {},
      params: { token: "invalid-token" },
      waitUntil: vi.fn(),
    } as any
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(404)
  })

  it("returns share metadata for valid token", async () => {
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue({
      draft_id: "draft-1",
      permission: "view",
      owner_id: "owner-1",
      owner_name: "Owner",
      owner_email: "owner@test.com",
      owner_avatar_url: "https://avatars.com/owner",
    })
    const ctx = {
      request: new Request("https://example.com/api/shared/valid-token"),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace, RELEASES_BUCKET: {} as R2Bucket },
      data: {},
      params: { token: "valid-token" },
      waitUntil: vi.fn(),
    } as any
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.draftId).toBe("draft-1")
    expect(body.permission).toBe("view")
    expect(body.owner.email).toBe("owner@test.com")
  })
})
