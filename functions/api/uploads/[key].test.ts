// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestPut, onRequestGet } from "./[key]"

vi.mock("../utils/auth", () => ({
  getSessionUser: vi.fn(),
}))

vi.mock("../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

import * as auth from "../utils/auth"
import * as rateLimit from "../utils/rate-limit"

const CLIENT_KEY = "11111111-1111-4111-8111-111111111111"
const SEED_KEY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"

interface TestUploadRow {
  id: string
  user_id: string
  draft_id: string | null
  type: string
  client_key: string
  r2_key: string
  created_at: number
}

function makeDb(insertChanges = 1, opts: { selectMissClientKeys?: string[]; insertError?: boolean } = {}) {
  const rows = new Map<string, TestUploadRow>()
  // Client keys the dedupe SELECT initially misses: simulates a concurrent
  // winner whose row commits after our SELECT but before our INSERT.
  const missed = new Set(opts.selectMissClientKeys ?? [])
  const prepareMock = vi.fn((sql: string) => {
    if (sql.startsWith("SELECT id, r2_key FROM uploads WHERE user_id = ?")) {
      return {
        bind: vi.fn((...args: string[]) => {
          const [userId, type, draftId] = args
          const row = Array.from(rows.values()).find(
            (r) =>
              r.user_id === userId &&
              r.type === type &&
              r.client_key === args[4] &&
              (r.draft_id ?? null) === (draftId || null),
          )
          const missThis = row ? missed.delete(row.client_key) : false
          return { first: vi.fn().mockResolvedValue(!missThis && row ? { id: row.id, r2_key: row.r2_key } : null) }
        }),
      }
    }
    if (sql.startsWith("SELECT id FROM drafts WHERE id = ? AND user_id = ?")) {
      return {
        bind: vi.fn((draftId: string, userId: string) => ({
          first: vi.fn().mockResolvedValue(draftId === "draft-1" && userId === "u1" ? { id: draftId } : null),
        })),
      }
    }
    if (sql.startsWith("SELECT id, user_id, r2_key FROM uploads WHERE id = ?")) {
      return {
        bind: vi.fn((id: string) => {
          const row = rows.get(id)
          return { first: vi.fn().mockResolvedValue(row ? { id: row.id, user_id: row.user_id, r2_key: row.r2_key } : null) }
        }),
      }
    }
    if (sql.includes("INTO uploads")) {
      return {
        bind: vi.fn((...args: unknown[]) => {
          const [id, userId, draftId, type, clientKey, r2Key, createdAt] = args as [string, string, string | null, string, string, string, number]
          return {
            run: vi.fn().mockImplementation(() => {
              if (opts.insertError) throw new Error("D1 unavailable")
              // Emulate the real UNIQUE partial indexes on
              // (user_id, type, draft_id, client_key): a conflicting row
              // (or an insert that is configured to fail) yields changes 0
              // and stores nothing.
              const duplicate = rows.has(id) || Array.from(rows.values()).some(
                (r) =>
                  r.user_id === userId &&
                  r.type === type &&
                  r.client_key === clientKey &&
                  (r.draft_id ?? null) === (draftId || null),
              )
              if (duplicate || insertChanges !== 1) return { meta: { changes: 0 } }
              rows.set(id, { id, user_id: userId, draft_id: draftId, type, client_key: clientKey, r2_key: r2Key, created_at: createdAt })
              return { meta: { changes: 1 } }
            }),
          }
        }),
      }
    }
    return {
      bind: vi.fn(() => ({ first: vi.fn().mockResolvedValue(null), run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }) })),
    }
  })
  return { db: { prepare: prepareMock } as unknown as D1Database, rows, prepare: prepareMock }
}

function mockBucket() {
  const stored = new Map<string, { blob: Blob; metadata: Record<string, string> }>()
  return {
    put: vi.fn(async (key: string, blob: Blob, options: { httpMetadata: Record<string, string> }) => { stored.set(key, { blob, metadata: options.httpMetadata }) }),
    get: vi.fn(async (key: string) => { const item = stored.get(key); return item ? { arrayBuffer: () => item.blob.arrayBuffer(), httpMetadata: item.metadata, body: item.blob.stream() } : null }),
    delete: vi.fn(async (key: string) => { stored.delete(key) }),
  } as unknown as R2Bucket
}

function makeContext(overrides: Record<string, unknown> = {}) {
  return {
    request: new Request("https://example.com/api/uploads/test-key"),
    env: {
      DB: makeDb().db,
      DATA_BUCKET: mockBucket(),
    },
    data: { logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } },
    params: { key: CLIENT_KEY },
    waitUntil: vi.fn(),
    ...overrides,
  } as any
}

function putRequest(headers: Record<string, string> = {}): Request {
  const contentType = headers["Content-Type"]
  const body = contentType === "image/png"
    ? new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    : contentType === "application/pdf"
      ? new TextEncoder().encode("%PDF-1.7")
      : new TextEncoder().encode("fake-image-data")
  return new Request(`https://example.com/api/uploads/${CLIENT_KEY}`, {
    method: "PUT",
    headers,
    body: new Blob([body]),
  })
}

describe("PUT /api/uploads/:key", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  })

  it("returns 401 when unauthenticated and no x-user-id is provided", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const ctx = makeContext({ request: putRequest() })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(401)
  })

  it("does not accept x-user-id as an authentication fallback", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const ctx = makeContext({
      request: putRequest({ "x-user-id": "u1", "Content-Type": "image/png", "x-upload-type": "chat-image" }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(401)
  })

  it("rejects a non-UUID client key", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const ctx = makeContext({
      params: { key: "not-a-uuid" },
      request: putRequest({ "x-user-id": "u1", "Content-Type": "image/png", "x-upload-type": "draft-image" }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(400)
    const data = await response.json() as Record<string, unknown>
    expect(data.error).toContain("Invalid upload key")
  })

  it("accepts a valid 21-character nanoid client key", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const ctx = makeContext({
      params: { key: "Rh8CvAuagyJ76wL1_l9eG" },
      request: putRequest({ "x-user-id": "u1", "Content-Type": "image/png", "x-upload-type": "chat-image" }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(200)
    const data = await response.json() as Record<string, unknown>
    expect(data.success).toBe(true)
  })

  it("requires x-upload-type header", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const ctx = makeContext({
      request: putRequest({ "x-user-id": "u1", "Content-Type": "image/png" }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(400)
    const data = await response.json() as Record<string, unknown>
    expect(data.error).toContain("Invalid upload type")
  })

  it("validates content type is image", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const ctx = makeContext({
      request: putRequest({ "x-user-id": "u1", "Content-Type": "text/plain", "x-upload-type": "draft-image" }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(415)
  })

  it("rejects media whose signature does not match its declared type", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const request = new Request(`https://example.com/api/uploads/${CLIENT_KEY}`, {
      method: "PUT",
      headers: { "Content-Type": "image/png", "x-upload-type": "chat-image" },
      body: new Blob([new TextEncoder().encode("not-a-png")]),
    })
    const response = await onRequestPut(makeContext({ request }))
    expect(response.status).toBe(415)
  })

  it("rejects raw HEIC content type with 415 (backstop)", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const ctx = makeContext({
      request: putRequest({ "x-user-id": "u1", "Content-Type": "image/heic", "x-upload-type": "draft-image", "x-draft-id": "draft-1" }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(415)
  })

  it("rejects SVG uploads because they are active browser documents", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const ctx = makeContext({
      request: putRequest({ "Content-Type": "image/svg+xml", "x-upload-type": "chat-image" }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(415)
  })

  it("rejects HEIF content type with 415 (backstop)", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const ctx = makeContext({
      request: putRequest({ "x-user-id": "u1", "Content-Type": "image/heif-sequence", "x-upload-type": "chat-image" }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(415)
  })

  it("requires x-draft-id header for draft-image type", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const ctx = makeContext({
      request: putRequest({ "x-user-id": "u1", "Content-Type": "image/png", "x-upload-type": "draft-image" }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(400)
    const data = await response.json() as Record<string, unknown>
    expect(data.error).toContain("x-draft-id")
  })

  it("rejects a draft-image upload for a missing or foreign draft", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const ctx = makeContext({
      request: putRequest({ "Content-Type": "image/png", "x-upload-type": "draft-image", "x-draft-id": "foreign-draft" }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(404)
  })

  it("accepts a valid upload and returns a server-generated key with no query params", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const { db, rows } = makeDb()
    const bucket = mockBucket()
    const ctx = makeContext({
      env: { DB: db, DATA_BUCKET: bucket },
      request: putRequest({ "x-user-id": "u1", "Content-Type": "image/png", "x-upload-type": "draft-image", "x-draft-id": "draft-1" }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(200)
    const data = await response.json() as Record<string, unknown>
    expect(data.success).toBe(true)
    expect(String(data.url)).toMatch(/^\/api\/uploads\/[0-9a-f-]{36}$/)
    expect(String(data.url)).not.toContain("?")
    expect(String(data.key)).toMatch(/^[0-9a-f-]{36}$/)

    const serverKey = String(data.key)
    const putCall = bucket.put as ReturnType<typeof vi.fn>
    expect(putCall).toHaveBeenCalledTimes(1)
    expect(putCall.mock.calls[0][0]).toBe(`drafts/u1/draft-1/images/${serverKey}`)
    expect(rows.size).toBe(1)
    expect(rows.get(serverKey)).toMatchObject({ user_id: "u1", draft_id: "draft-1", type: "draft-image", client_key: CLIENT_KEY })
  })

  it("removes a newly written R2 object when its upload-row insert fails", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const { db } = makeDb(1, { insertError: true })
    const bucket = mockBucket()
    const response = await onRequestPut(makeContext({
      env: { DB: db, DATA_BUCKET: bucket },
      request: putRequest({ "Content-Type": "image/png", "x-upload-type": "draft-image", "x-draft-id": "draft-1" }),
    }))
    expect(response.status).toBe(500)
    expect(bucket.put).toHaveBeenCalledOnce()
    expect(bucket.delete).toHaveBeenCalledWith(expect.stringMatching(/^drafts\/u1\/draft-1\/images\//))
  })

  it("stores chat images under chat-images prefix with no draft", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const { db, rows } = makeDb()
    const bucket = mockBucket()
    const ctx = makeContext({
      env: { DB: db, DATA_BUCKET: bucket },
      request: putRequest({ "x-user-id": "u1", "Content-Type": "image/png", "x-upload-type": "chat-image" }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(200)
    const data = await response.json() as Record<string, unknown>
    const serverKey = String(data.key)
    const putCall = bucket.put as ReturnType<typeof vi.fn>
    expect(putCall.mock.calls[0][0]).toBe(`chat-images/u1/${serverKey}`)
    expect(rows.get(serverKey)?.draft_id).toBeNull()
  })

  it("reuses the same object on retry with the same client key", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const { db, rows } = makeDb()
    const bucket = mockBucket()
    const env = { DB: db, DATA_BUCKET: bucket }

    const first = await onRequestPut(makeContext({
      env,
      request: putRequest({ "x-user-id": "u1", "Content-Type": "image/png", "x-upload-type": "draft-image", "x-draft-id": "draft-1" }),
    }))
    const firstData = await first.json() as Record<string, unknown>

    const second = await onRequestPut(makeContext({
      env,
      request: putRequest({ "x-user-id": "u1", "Content-Type": "image/png", "x-upload-type": "draft-image", "x-draft-id": "draft-1" }),
    }))
    const secondData = await second.json() as Record<string, unknown>

    expect(first.status).toBe(200)
    expect(second.status).toBe(200)
    expect(secondData.url).toBe(firstData.url)
    expect(secondData.key).toBe(firstData.key)
    expect(rows.size).toBe(1)

    const putCall = bucket.put as ReturnType<typeof vi.fn>
    expect(putCall).toHaveBeenCalledTimes(1)
  })

  it("rejects replacement bytes under an existing immutable upload key", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const { db } = makeDb()
    const bucket = mockBucket()
    const env = { DB: db, DATA_BUCKET: bucket }
    const headers = { "Content-Type": "image/png", "x-upload-type": "draft-image", "x-draft-id": "draft-1" }
    const first = await onRequestPut(makeContext({ env, request: putRequest(headers) }))
    expect(first.status).toBe(200)
    const changed = new Request(`https://example.com/api/uploads/${CLIENT_KEY}`, {
      method: "PUT", headers,
      body: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]),
    })
    const second = await onRequestPut(makeContext({ env, request: changed }))
    expect(second.status).toBe(409)
    expect(bucket.put).toHaveBeenCalledTimes(1)
  })

  it("returns 500 and rolls back when the row insert fails with no competing row", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const { db } = makeDb(0)
    const bucket = mockBucket()
    const ctx = makeContext({
      env: { DB: db, DATA_BUCKET: bucket },
      request: putRequest({ "x-user-id": "u1", "Content-Type": "image/png", "x-upload-type": "draft-image", "x-draft-id": "draft-1" }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(500)
    const deleteCall = bucket.delete as ReturnType<typeof vi.fn>
    expect(deleteCall).toHaveBeenCalledTimes(1)
    expect(String(deleteCall.mock.calls[0][0])).toContain("drafts/u1/draft-1/images/")
  })

  it("resolves a dedupe race by reusing the winner's row and object", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    // The winner commits after our SELECT but before our INSERT: the dedupe
    // SELECT misses it once, then the INSERT conflicts with it.
    const { db, rows } = makeDb(1, { selectMissClientKeys: [CLIENT_KEY] })
    const bucket = mockBucket()

    const WINNER_KEY = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
    rows.set(WINNER_KEY, {
      id: WINNER_KEY,
      user_id: "u1",
      draft_id: "draft-1",
      type: "draft-image",
      client_key: CLIENT_KEY,
      r2_key: `drafts/u1/draft-1/images/${WINNER_KEY}`,
      created_at: Date.now(),
    })

    await bucket.put(`drafts/u1/draft-1/images/${WINNER_KEY}`, await putRequest({ "Content-Type": "image/png" }).blob(), { httpMetadata: { contentType: "image/png" } })
    vi.mocked(bucket.put).mockClear()
    const ctx = makeContext({
      env: { DB: db, DATA_BUCKET: bucket },
      request: putRequest({ "x-user-id": "u1", "Content-Type": "image/png", "x-upload-type": "draft-image", "x-draft-id": "draft-1" }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(200)
    const data = await response.json() as Record<string, unknown>
    expect(data.key).toBe(WINNER_KEY)
    expect(data.url).toBe(`/api/uploads/${WINNER_KEY}`)

    // Our just-written object is removed and the winner's object is
    // preserved without another write; no new row is created.
    const putCall = bucket.put as ReturnType<typeof vi.fn>
    const deleteCall = bucket.delete as ReturnType<typeof vi.fn>
    expect(putCall).toHaveBeenCalledTimes(1)
    expect(deleteCall).toHaveBeenCalledTimes(1)
    expect(deleteCall.mock.calls[0][0]).toBe(putCall.mock.calls[0][0])
    expect(deleteCall.mock.calls[0][0]).not.toBe(`drafts/u1/draft-1/images/${WINNER_KEY}`)
    expect(rows.size).toBe(1)
    expect(rows.get(WINNER_KEY)).toBeDefined()
  })

  it("sanitizes quotes and tabs in x-filename before storing", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const { db } = makeDb()
    const bucket = mockBucket()
    const ctx = makeContext({
      env: { DB: db, DATA_BUCKET: bucket },
      request: putRequest({
        "x-user-id": "u1", "Content-Type": "image/png", "x-upload-type": "draft-image", "x-draft-id": "draft-1",
        "x-filename": 'evil"name\t.png',
      }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(200)
    const putCall = bucket.put as ReturnType<typeof vi.fn>
    expect(putCall.mock.calls[0][2].httpMetadata.contentDisposition).toBe('inline; filename="evilname.png"')
  })

  it("falls back to a default filename when x-filename is empty or whitespace", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const { db } = makeDb()
    const bucket = mockBucket()
    const ctx = makeContext({
      env: { DB: db, DATA_BUCKET: bucket },
      request: putRequest({
        "x-user-id": "u1", "Content-Type": "image/png", "x-upload-type": "draft-image", "x-draft-id": "draft-1",
        "x-filename": "   ",
      }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(200)
    const putCall = bucket.put as ReturnType<typeof vi.fn>
    expect(putCall.mock.calls[0][2].httpMetadata.contentDisposition).toBe('inline; filename="image"')
  })

  it("truncates overly long filenames", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const { db } = makeDb()
    const bucket = mockBucket()
    const ctx = makeContext({
      env: { DB: db, DATA_BUCKET: bucket },
      request: putRequest({
        "x-user-id": "u1", "Content-Type": "image/png", "x-upload-type": "draft-image", "x-draft-id": "draft-1",
        "x-filename": `${"a".repeat(300)}.png`,
      }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(200)
    const putCall = bucket.put as ReturnType<typeof vi.fn>
    expect(putCall.mock.calls[0][2].httpMetadata.contentDisposition).toBe(`inline; filename="${"a".repeat(100)}"`)
  })

  it("returns 500 when the bucket put fails", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const { db } = makeDb()
    const bucket = mockBucket()
    bucket.put = vi.fn().mockRejectedValue(new Error("R2 write failure"))
    const ctx = makeContext({
      env: { DB: db, DATA_BUCKET: bucket },
      request: putRequest({ "x-user-id": "u1", "Content-Type": "image/png", "x-upload-type": "draft-image", "x-draft-id": "draft-1" }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(500)
  })

  it("rejects files over 20MB via Content-Length", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const ctx = makeContext({
      request: putRequest({
        "x-user-id": "u1", "Content-Type": "image/png", "x-upload-type": "draft-image", "x-draft-id": "draft-1",
        "Content-Length": String(21 * 1024 * 1024),
      }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(413)
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const ctx = makeContext({
      request: putRequest({ "x-user-id": "u1", "Content-Type": "image/png", "x-upload-type": "draft-image", "x-draft-id": "draft-1" }),
    })
    const response = await onRequestPut(ctx)
    expect(response.status).toBe(429)
    expect(rateLimit.isRateLimited).toHaveBeenCalledWith(expect.any(Object), "u1", 60, 60, "uploads")
  })
})

describe("GET /api/uploads/:key", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  })

  function seed(rows: Map<string, TestUploadRow>) {
    rows.set(SEED_KEY, {
      id: SEED_KEY,
      user_id: "u1",
      draft_id: "draft-1",
      type: "draft-image",
      client_key: CLIENT_KEY,
      r2_key: `drafts/u1/draft-1/images/${SEED_KEY}`,
      created_at: Date.now(),
    })
  }

  it("returns 400 when the key is empty", async () => {
    const ctx = makeContext({ params: { key: "" } })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(400)
  })

  it("returns 404 for an unknown key", async () => {
    const { db } = makeDb()
    const ctx = makeContext({
      env: { DB: db, DATA_BUCKET: mockBucket() },
      params: { key: "unknown" },
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(404)
  })

  it("serves the file to the owner", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1" } } as any)
    const { db, rows } = makeDb()
    seed(rows)
    const bucket = mockBucket()
    bucket.get = vi.fn().mockResolvedValue({
      body: new Blob(["image-data"]),
      httpMetadata: { contentType: "image/png", contentDisposition: 'inline; filename="photo.png"' },
    })
    const ctx = makeContext({
      env: { DB: db, DATA_BUCKET: bucket },
      params: { key: SEED_KEY },
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    expect(response.headers.get("Content-Type")).toBe("image/png")
    expect(response.headers.get("x-filename")).toBe("photo.png")
    expect(response.headers.get("Cache-Control")).toBe("private, max-age=31536000, immutable")
  })

  it("returns 403 when an authenticated non-owner requests the file", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "other-user" } } as any)
    const { db, rows } = makeDb()
    seed(rows)
    const ctx = makeContext({
      env: { DB: db, DATA_BUCKET: mockBucket() },
      params: { key: SEED_KEY },
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(403)
  })

  it("serves the file to anonymous callers via capability URL", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const { db, rows } = makeDb()
    seed(rows)
    const bucket = mockBucket()
    bucket.get = vi.fn().mockResolvedValue({
      body: new Blob(["image-data"]),
      httpMetadata: { contentType: "image/png", contentDisposition: 'inline; filename="photo.png"' },
    })
    const ctx = makeContext({
      env: { DB: db, DATA_BUCKET: bucket },
      params: { key: SEED_KEY },
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
  })

  it("downgrades legacy active MIME metadata to a non-executable download", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const { db, rows } = makeDb()
    seed(rows)
    const bucket = mockBucket()
    bucket.get = vi.fn().mockResolvedValue({
      body: new Blob(["<svg><script>alert(1)</script></svg>"]),
      httpMetadata: { contentType: "image/svg+xml", contentDisposition: 'inline; filename="legacy.svg"' },
    })
    const response = await onRequestGet(makeContext({
      env: { DB: db, DATA_BUCKET: bucket },
      params: { key: SEED_KEY },
    }))
    expect(response.status).toBe(200)
    expect(response.headers.get("Content-Type")).toBe("application/octet-stream")
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff")
    expect(response.headers.get("Content-Security-Policy")).toBe("default-src 'none'; sandbox")
    expect(response.headers.get("Content-Disposition")).toBe('attachment; filename="legacy.svg"')
  })

  it("returns 404 when the row exists but the object is missing", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const { db, rows } = makeDb()
    seed(rows)
    const ctx = makeContext({
      env: { DB: db, DATA_BUCKET: mockBucket() },
      params: { key: SEED_KEY },
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(404)
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const ctx = makeContext({
      params: { key: SEED_KEY },
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(429)
    expect(rateLimit.isRateLimited).toHaveBeenCalledWith(expect.any(Object), "unknown", 600, 60, "uploads")
  })

  it("sanitizes the x-filename header when stored metadata contains control characters", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const { db, rows } = makeDb()
    seed(rows)
    const bucket = mockBucket()
    bucket.get = vi.fn().mockResolvedValue({
      body: new Blob(["image-data"]),
      httpMetadata: { contentType: "image/png", contentDisposition: 'inline; filename="photo\r\n.png"' },
    })
    const ctx = makeContext({
      env: { DB: db, DATA_BUCKET: bucket },
      params: { key: SEED_KEY },
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    expect(response.headers.get("x-filename")).toBe("photo.png")
  })

  it("returns 500 on R2 get failure", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const logger = { error: vi.fn(), info: vi.fn(), warn: vi.fn() }
    const { db, rows } = makeDb()
    seed(rows)
    const bucket = mockBucket()
    bucket.get = vi.fn().mockRejectedValue(new Error("R2 read failure"))
    const ctx = makeContext({
      env: { DB: db, DATA_BUCKET: bucket },
      data: { logger },
      params: { key: SEED_KEY },
    })
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(500)
    expect(logger.error).toHaveBeenCalled()
  })
})
