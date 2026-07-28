// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestPost } from "./migrate"

vi.mock("../utils/auth", () => ({
  getSessionUser: vi.fn(),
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

vi.mock("../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

import { getSessionUser } from "../utils/auth"
import * as rateLimit from "../utils/rate-limit"

function mockLogger() {
  return { info: vi.fn(), error: vi.fn(), warn: vi.fn() }
}

function makeContext(overrides: Record<string, unknown> = {}) {
  const firstMock = vi.fn().mockResolvedValue(null)
  const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
  const bindMock = vi.fn().mockReturnValue({ first: firstMock, run: runMock })
  const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
  const db = { prepare: prepareMock } as unknown as D1Database

  const putMock = vi.fn().mockResolvedValue({})
  const bucket = { put: putMock } as unknown as R2Bucket

  return {
    request: new Request("https://example.com/api/drafts/migrate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        drafts: [{
          id: "draft-1",
          title: "Migrated Draft",
          blocks: [{ id: "b1", type: "section", data: {} }],
          pdfOptions: {},
          selectedId: "b1",
          updatedAt: 1000,
        }],
      }),
    }),
    env: { DB: db, AGENT_SESSIONS: {} as KVNamespace, RELEASES_BUCKET: bucket },
    data: { logger: mockLogger() },
    params: {},
    waitUntil: vi.fn(),
    ...overrides,
  } as any
}

describe("drafts/migrate onRequestPost", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
    vi.mocked(getSessionUser).mockResolvedValue({
      user: { id: "user-1", email: "a@b.com", name: "User" },
    } as any)
  })

  it("returns 401 when not authenticated and no x-user-id", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null)
    const ctx = makeContext({
      request: new Request("https://example.com/api/drafts/migrate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ drafts: [] }),
      }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(401)
  })

  it("returns 400 when no drafts provided", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/drafts/migrate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ drafts: [] }),
      }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
  })

  it("imports drafts and returns count", async () => {
    const ctx = makeContext()
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.imported).toBe(1)
    expect(body.skipped).toBe(0)
  })

  it("skips draft when remote is newer", async () => {
    const firstMock = vi.fn().mockResolvedValue({ updated_at: 2000 })
    const runMock = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
    const bindMock = vi.fn().mockReturnValue({ first: firstMock, run: runMock })
    const prepareMock = vi.fn().mockReturnValue({ bind: bindMock })
    const db = { prepare: prepareMock } as unknown as D1Database

    const ctx = makeContext({ env: { ...makeContext({}).env, DB: db } })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.imported).toBe(0)
    expect(body.skipped).toBe(1)
  })

  it("handles images in drafts", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/drafts/migrate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          drafts: [{
            id: "draft-img",
            title: "With Images",
            blocks: [{ id: "b1", type: "image", data: {} }],
            pdfOptions: {},
            selectedId: "b1",
            updatedAt: 1000,
            images: [{
              blockId: "img-1",
              contentType: "image/png",
              filename: "test.png",
              base64: "iVBORw0KGgo=",
            }],
          }],
        }),
      }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.imported).toBe(1)
  })

  it("continues on per-draft failure", async () => {
    const putMock = vi.fn().mockRejectedValue(new Error("R2 write failed"))
    const bucket = { put: putMock } as unknown as R2Bucket

    const ctx = makeContext({
      env: { ...makeContext({}).env, RELEASES_BUCKET: bucket },
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.imported).toBe(0)
    expect(body.skipped).toBe(1)
  })
})
