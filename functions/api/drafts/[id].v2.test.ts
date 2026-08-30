// @vitest-environment node
import { describe, expect, it, vi, beforeEach } from "vitest"
import { onRequestGet, onRequestPatch, onRequestPut } from "./[id]"

vi.mock("../utils/auth", () => ({
  getContextSessionUser: vi.fn(),
}))

vi.mock("../utils/rate-limit", () => ({
  isRateLimitedWithBinding: vi.fn(),
}))

import * as auth from "../utils/auth"
import * as rateLimit from "../utils/rate-limit"

const document = {
  version: 2,
  id: "draft-1",
  title: "Native document",
  content: [{ id: "node-1", type: "p", children: [{ text: "Hello", bold: true }] }],
  variables: [],
  publishing: {},
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
}

function makeDb(firstValues: unknown[] = []) {
  const first = vi.fn()
  for (const value of firstValues) first.mockResolvedValueOnce(value)
  first.mockResolvedValue(null)
  const bind = vi.fn(() => ({ first, run: vi.fn().mockResolvedValue({}), all: vi.fn().mockResolvedValue({ results: [] }) }))
  return { db: { prepare: vi.fn(() => ({ bind })) } as unknown as D1Database, first, bind }
}

function makeContext(overrides: Record<string, unknown> = {}) {
  const { db } = makeDb()
  const bucket = {
    get: vi.fn(),
    put: vi.fn().mockResolvedValue(undefined),
  }
  return {
    request: new Request("https://example.com/api/drafts/draft-1"),
    env: { DB: db, DATA_BUCKET: bucket, RATE_LIMITER_DRAFTS: undefined },
    data: { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } },
    params: { id: "draft-1" },
    ...overrides,
  } as any
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(rateLimit.isRateLimitedWithBinding).mockResolvedValue({ limited: false, retryAfter: null })
  vi.mocked(auth.getContextSessionUser).mockResolvedValue({ user: { id: "user-1" } } as any)
})

describe("V2 draft endpoint", () => {
  it("accepts and returns a native Plate document", async () => {
    const { db } = makeDb([{ version: 3, user_id: "user-1", folder_id: null, document_version: 2 }])
    const ctx = makeContext({ env: { DB: db, DATA_BUCKET: { get: vi.fn().mockResolvedValue({ json: vi.fn().mockResolvedValue(document) }) } } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    expect((await response.json()).content[0].children[0]).toMatchObject({ text: "Hello", bold: true })
  })

  it("rejects V1/block payloads and malformed descendants", async () => {
    const v1Request = new Request("https://example.com/api/drafts/draft-1", {
      method: "PUT", body: JSON.stringify({ version: 1, id: "draft-1", blocks: [] }),
    })
    expect((await onRequestPut(makeContext({ request: v1Request }))).status).toBe(400)

    const malformedRequest = new Request("https://example.com/api/drafts/draft-1", {
      method: "PUT", body: JSON.stringify({ ...document, content: [{ id: "node-1", type: "p", children: [{ children: "bad" }] }] }),
    })
    expect((await onRequestPut(makeContext({ request: malformedRequest }))).status).toBe(400)
  })

  it("rejects a legacy indexed document instead of overwriting it", async () => {
    const { db } = makeDb([null, { user_id: "user-1", document_version: 1 }])
    const request = new Request("https://example.com/api/drafts/draft-1", {
      method: "PUT", body: JSON.stringify({ ...document, mutationId: "mutation-legacy-1" }),
    })
    const response = await onRequestPut(makeContext({ request, env: { DB: db, DATA_BUCKET: { get: vi.fn(), put: vi.fn() } } }))
    expect(response.status).toBe(415)
    expect((await response.json()).code).toBe("UNSUPPORTED_LEGACY_FORMAT")
  })

  it("does not trust a caller-supplied user id when no session exists", async () => {
    vi.mocked(auth.getContextSessionUser).mockResolvedValue(null)
    const request = new Request("https://example.com/api/drafts/draft-1", { headers: { "x-user-id": "user-1" } })
    expect((await onRequestGet(makeContext({ request }))).status).toBe(401)
  })

  it("persists a same-ID replacement with its final order", async () => {
    const row = { version: 3, user_id: "user-1", document_version: 2, object_key: "draft-object" }
    const updated = vi.fn().mockResolvedValue({ version: 4 })
    const prepare = vi.fn()
      .mockReturnValueOnce({ bind: vi.fn(() => ({ first: vi.fn().mockResolvedValue(null) })) })
      .mockReturnValueOnce({ bind: vi.fn(() => ({ first: vi.fn().mockResolvedValue(row) })) })
      .mockReturnValueOnce({ bind: vi.fn(() => ({ first: updated })) })
      .mockReturnValueOnce({ bind: vi.fn(() => ({ run: vi.fn().mockResolvedValue({}) })) })
    const db = { prepare } as unknown as D1Database
    const bucket = { get: vi.fn().mockResolvedValue({ json: vi.fn().mockResolvedValue(document) }), put: vi.fn() }
    const request = new Request("https://example.com/api/drafts/draft-1", {
      method: "PATCH",
      body: JSON.stringify({
        baseVersion: 3,
        mutationId: "mutation-patch-1",
        changedNodes: [{ id: "node-1", node: { id: "node-1", type: "p", children: [{ text: "Replacement" }] } }],
        order: ["node-1"],
        updatedAt: "2026-08-30T00:00:00.000Z",
      }),
    })
    const response = await onRequestPatch(makeContext({ request, env: { DB: db, DATA_BUCKET: bucket } }))
    expect(response.status).toBe(200)
    expect(updated).toHaveBeenCalled()
  })

  it("replays an acknowledged mutation without touching R2", async () => {
    const body = {
      baseVersion: 3,
      mutationId: "mutation-replay-1",
      changedNodes: [{ id: "node-1", node: { id: "node-1", type: "p", children: [{ text: "Replacement" }] } }],
      updatedAt: "2026-08-30T00:00:00.000Z",
    }
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(body)))
    const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
    const db = {
      prepare: vi.fn(() => ({
        bind: vi.fn(() => ({ first: vi.fn().mockResolvedValue({ request_hash: hash, version: 4 }) })),
      })),
    } as unknown as D1Database
    const bucket = { get: vi.fn(), put: vi.fn() }
    const request = new Request("https://example.com/api/drafts/draft-1", { method: "PATCH", body: JSON.stringify(body) })

    const response = await onRequestPatch(makeContext({ request, env: { DB: db, DATA_BUCKET: bucket } }))

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ version: 4, replayed: true })
    expect(bucket.get).not.toHaveBeenCalled()
  })
})
