// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestGet } from "./content"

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

import { getSessionUser } from "../../utils/auth"
import * as rateLimit from "../../utils/rate-limit"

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

describe("shared/[token]/content onRequestGet", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 5 })
    const { db } = chainableDb()
    const ctx = {
      request: new Request("https://example.com/api/shared/tok-123/content"),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace, RELEASES_BUCKET: {} as R2Bucket },
      data: {},
      params: { token: "tok-123" },
      waitUntil: vi.fn(),
    } as any
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(429)
  })

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce(null)
    const { db } = chainableDb()
    const ctx = {
      request: new Request("https://example.com/api/shared/tok-123/content"),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace, RELEASES_BUCKET: {} as R2Bucket },
      data: {},
      params: { token: "tok-123" },
      waitUntil: vi.fn(),
    } as any
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(401)
  })

  it("returns 404 when share link not found", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "viewer-1", email: "v@b.com", name: "Viewer" },
    } as any)
    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue(null)

    const ctx = {
      request: new Request("https://example.com/api/shared/invalid/content"),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace, RELEASES_BUCKET: {} as R2Bucket },
      data: {},
      params: { token: "invalid" },
      waitUntil: vi.fn(),
    } as any
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(404)
  })

  it("returns draft content for valid share token", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "viewer-1", email: "v@b.com", name: "Viewer" },
    } as any)

    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue({
      draft_id: "draft-1",
      permission: "edit",
      owner_id: "owner-1",
      version: 3,
    })

    const bucket = {
      get: vi.fn().mockResolvedValue({
        json: () => Promise.resolve({
          title: "Shared Draft",
          blocks: [{ id: "b1", type: "section", data: {} }],
          pdfOptions: {},
        }),
      }),
    } as unknown as R2Bucket

    const ctx = {
      request: new Request("https://example.com/api/shared/valid-token/content"),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace, RELEASES_BUCKET: bucket },
      data: {},
      params: { token: "valid-token" },
      waitUntil: vi.fn(),
    } as any
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.title).toBe("Shared Draft")
    expect(body._permission).toBe("edit")
    expect(body._sharedBy).toBe("owner-1")
    expect(body._version).toBe(3)
  })

  it("returns 404 when R2 object not found", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce({
      user: { id: "viewer-1", email: "v@b.com", name: "Viewer" },
    } as any)

    const { db, firstMock } = chainableDb()
    firstMock.mockResolvedValue({
      draft_id: "draft-1",
      permission: "view",
      owner_id: "owner-1",
      version: 1,
    })

    const bucket = {
      get: vi.fn().mockResolvedValue(null),
    } as unknown as R2Bucket

    const ctx = {
      request: new Request("https://example.com/api/shared/valid-token/content"),
      env: { DB: db, AGENT_SESSIONS: {} as KVNamespace, RELEASES_BUCKET: bucket },
      data: {},
      params: { token: "valid-token" },
      waitUntil: vi.fn(),
    } as any
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(404)
  })
})
