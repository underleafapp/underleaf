// @vitest-environment node
import { describe, expect, it, vi, beforeEach } from "vitest"
import { onRequestGet, onRequestPut } from "./[id]"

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
  schemaRevision: 2,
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

  it("migrates and serves legacy equation nodes missing texExpression", async () => {
    const legacyDoc = {
      ...document,
      content: [
        { id: "node-1", type: "equation", children: [{ text: "E = mc^2" }] },
      ],
    }
    const { db } = makeDb([{ version: 3, user_id: "user-1", folder_id: null, document_version: 2 }])
    const ctx = makeContext({ env: { DB: db, DATA_BUCKET: { get: vi.fn().mockResolvedValue({ json: vi.fn().mockResolvedValue(legacyDoc) }) } } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.content[0]).toMatchObject({
      id: "node-1",
      type: "equation",
      texExpression: "E = mc^2",
      children: [{ text: "" }],
    })
  })

  it("applies rate limiting keyed by user id with 120/min limit on PUT", async () => {
    const { db } = makeDb([{ version: 1, user_id: "user-1", document_version: 2 }])
    const request = new Request("https://example.com/api/drafts/draft-1", {
      method: "PUT",
      body: JSON.stringify({ ...document, clientVersion: 1 }),
    })
    await onRequestPut(makeContext({ request, env: { DB: db, DATA_BUCKET: { get: vi.fn(), put: vi.fn() } } }))
    expect(rateLimit.isRateLimitedWithBinding).toHaveBeenCalledWith(
      db,
      "user-1",
      120,
      60,
      "drafts",
      undefined,
    )
  })

  it("successfully persists a document save on valid PUT with mutationId", async () => {
    const db = {
      prepare: vi.fn((query: string) => ({
        bind: vi.fn(() => ({
          first: vi.fn(async () => {
            if (query.includes("draft_save_receipts")) return null
            if (query.includes("FROM drafts WHERE id = ?")) return null // new draft
            if (query.includes("INSERT INTO drafts") || query.includes("UPDATE drafts SET")) return { version: 1 }
            return null
          }),
          run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }),
          all: vi.fn().mockResolvedValue({ results: [] }),
        })),
      })),
    } as unknown as D1Database
    const bucket = {
      get: vi.fn(),
      put: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
    }

    const request = new Request("https://example.com/api/drafts/draft-1", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...document,
        mutationId: "mutation-save-success-1234",
      }),
    })

    const ctx = makeContext({ request, env: { DB: db, DATA_BUCKET: bucket } })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(200)
    const jsonBody = await response.json()
    expect(jsonBody).toEqual({ success: true, version: 1, replayed: false })
    expect(bucket.put).toHaveBeenCalledTimes(1)
    expect(bucket.delete).not.toHaveBeenCalled()
  })
})
