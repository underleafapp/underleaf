// @vitest-environment node
import { describe, expect, it, vi, beforeEach } from "vitest"
import { onRequestPut } from "./[id]"
import { deleteDraftResources } from "../utils/drafts"
import { onRequestPost as onSnapshotPost } from "./[id]/snapshots/index"

vi.mock("../utils/auth", () => ({
  getContextSessionUser: vi.fn(),
  getSessionUser: vi.fn(),
}))

vi.mock("../utils/rate-limit", () => ({
  isRateLimitedWithBinding: vi.fn(),
  isRateLimited: vi.fn(),
}))

import * as auth from "../utils/auth"
import * as rateLimit from "../utils/rate-limit"

const baseDocument = {
  version: 2,
  schemaRevision: 2,
  id: "draft-concurrency",
  title: "Server Concurrency Doc",
  content: [{ id: "n1", type: "p", children: [{ text: "Content" }] }],
  variables: [],
  publishing: {},
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(rateLimit.isRateLimitedWithBinding).mockResolvedValue({ limited: false, retryAfter: null })
  vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false } as any)
  vi.mocked(auth.getContextSessionUser).mockResolvedValue({ user: { id: "user-1" } } as any)
  vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "user-1" } } as any)
})

describe("Server-side Draft & Snapshot Concurrency Adversarial Tests", () => {
  it("Test 1: Canonical JSON stringify prevents false 409 IDEMPOTENCY_KEY_REUSE when keys are permuted", async () => {
    let savedReceiptHash: string | null = null
    let savedReceiptVersion: number = 2

    const db = {
      prepare: vi.fn((query: string) => ({
        bind: vi.fn((...args: unknown[]) => ({
          first: vi.fn(async () => {
            if (query.includes("draft_save_receipts")) {
              return savedReceiptHash
                ? { request_hash: savedReceiptHash, version: savedReceiptVersion }
                : null
            }
            if (query.includes("FROM drafts WHERE id = ?")) {
              return { user_id: "user-1", document_version: 2, version: 2, trashed_at: null }
            }
            if (query.includes("UPDATE drafts SET") || query.includes("INSERT INTO drafts")) {
              return { version: 3 }
            }
            return null
          }),
          run: vi.fn(async () => {
            if (query.includes("draft_save_receipts")) {
              savedReceiptHash = args[3] as string
              savedReceiptVersion = args[4] as number
            }
            return { meta: { changes: 1 } }
          }),
        })),
      })),
      batch: vi.fn(async () => []),
    } as unknown as D1Database

    const bucket = {
      put: vi.fn().mockResolvedValue(undefined),
    } as unknown as R2Bucket

    // First request: keys in standard order
    const bodyA = {
      ...baseDocument,
      clientVersion: 2,
      mutationId: "mutation-stable-1234",
    }
    const ctxA = {
      request: new Request("https://example.com/api/drafts/draft-concurrency", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyA),
      }),
      env: { DB: db, DATA_BUCKET: bucket },
      data: { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } },
      params: { id: "draft-concurrency" },
    } as any

    const resA = await onRequestPut(ctxA)
    expect(resA.status).toBe(200)
    expect(savedReceiptHash).toBeTruthy()

    // Second request (retry): keys permuted in different order
    const bodyB = {
      mutationId: "mutation-stable-1234",
      publishing: {},
      title: "Server Concurrency Doc",
      clientVersion: 2,
      variables: [],
      content: [{ id: "n1", type: "p", children: [{ text: "Content" }] }],
      id: "draft-concurrency",
      updatedAt: "2026-01-01T00:00:00.000Z",
      createdAt: "2026-01-01T00:00:00.000Z",
      version: 2,
      schemaRevision: 2,
    }
    const ctxB = {
      request: new Request("https://example.com/api/drafts/draft-concurrency", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyB),
      }),
      env: { DB: db, DATA_BUCKET: bucket },
      data: { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } },
      params: { id: "draft-concurrency" },
    } as any

    const resB = await onRequestPut(ctxB)
    expect(resB.status).toBe(200)
    const jsonB = await resB.json()
    // Must be recognized as an idempotent replay without throwing IDEMPOTENCY_KEY_REUSE 409!
    expect(jsonB.replayed).toBe(true)
  })

  it("Test 2: deleteDraftResources cleans up draft_save_receipts in D1 batch", async () => {
    const executedQueries: string[] = []
    const db = {
      prepare: vi.fn((query: string) => {
        executedQueries.push(query)
        return {
          bind: vi.fn(() => ({
            all: vi.fn(async () => ({
              results: [
                { id: "draft-1", user_id: "user-1", document_version: 2, object_key: "k1" },
                { id: "draft-2", user_id: "user-1", document_version: 2, object_key: "k2" },
              ],
            })),
            first: vi.fn(async () => null),
            run: vi.fn(async () => ({ meta: { changes: 1 } })),
          })),
        }
      }),
      batch: vi.fn(async () => []),
    } as unknown as D1Database

    const bucket = {
      list: vi.fn(async () => ({ objects: [], cursor: undefined })),
      delete: vi.fn().mockResolvedValue(undefined),
    } as unknown as R2Bucket

    await deleteDraftResources(db, bucket, ["draft-1", "draft-2"], "user-1", "user-1")

    expect(executedQueries.some((q) => q.includes("DELETE FROM draft_save_receipts"))).toBe(true)
  })

  it("Test 3: URL-encoded draftId parameter is decoded and matches unencoded document ID", async () => {
    const docWithSpaces = {
      ...baseDocument,
      id: "my draft with spaces",
      clientVersion: 1,
      mutationId: "mutation-url-encoded-1234",
    }

    const db = {
      prepare: vi.fn((query: string) => ({
        bind: vi.fn(() => ({
          first: vi.fn(async () => {
            if (query.includes("FROM drafts WHERE id = ?")) {
              return { user_id: "user-1", document_version: 2, version: 1, trashed_at: null }
            }
            if (query.includes("UPDATE drafts SET") || query.includes("INSERT INTO drafts")) {
              return { version: 2 }
            }
            return null
          }),
          run: vi.fn(async () => ({ meta: { changes: 1 } })),
        })),
      })),
    } as unknown as D1Database

    const bucket = {
      put: vi.fn().mockResolvedValue(undefined),
    } as unknown as R2Bucket

    const ctx = {
      request: new Request("https://example.com/api/drafts/my%20draft%20with%20spaces", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(docWithSpaces),
      }),
      env: { DB: db, DATA_BUCKET: bucket },
      data: { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } },
      params: { id: "my%20draft%20with%20spaces" },
    } as any

    const res = await onRequestPut(ctx)
    // Should NOT fail with 400 DOCUMENT_VALIDATION_FAILED
    expect(res.status).toBe(200)
  })

  it("Test 4: Snapshot upsert with changes === 0 returns 200 replay if ID belongs to same draft", async () => {
    const db = {
      prepare: vi.fn((query: string) => ({
        bind: vi.fn(() => ({
          first: vi.fn(async () => {
            if (query.includes("SELECT document_version FROM drafts")) {
              return { document_version: 2 }
            }
            if (query.includes("SELECT draft_id FROM version_snapshots")) {
              return { draft_id: "draft-snap-1" }
            }
            return null
          }),
          run: vi.fn(async () => ({
            meta: { changes: 0 }, // Simulation of ON CONFLICT no-op or matching write
          })),
        })),
      })),
    } as unknown as D1Database

    const snapshotPayload = {
      id: "snap-duplicate-id",
      type: "auto_save",
      data: {
        title: "Snap Title",
        content: [{ id: "n1", type: "p", children: [{ text: "content" }] }],
        publishing: {},
        variables: [],
      },
    }

    const ctx = {
      request: new Request("https://example.com/api/drafts/draft-snap-1/snapshots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(snapshotPayload),
      }),
      env: { DB: db },
      data: { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } },
      params: { id: "draft-snap-1" },
    } as any

    const res = await onSnapshotPost(ctx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.replayed).toBe(true)
  })

  it("Test 5: PUT to a trashed draft is rejected with 400 DRAFT_TRASHED", async () => {
    const db = {
      prepare: vi.fn((query: string) => ({
        bind: vi.fn(() => ({
          first: vi.fn(async () => {
            if (query.includes("draft_save_receipts")) {
              return null
            }
            if (query.includes("FROM drafts WHERE id = ?")) {
              return {
                user_id: "user-1",
                document_version: 2,
                version: 1,
                trashed_at: Date.now() - 10000,
              }
            }
            return null
          }),
          run: vi.fn().mockResolvedValue({}),
        })),
      })),
    } as unknown as D1Database

    const ctx = {
      request: new Request("https://example.com/api/drafts/draft-concurrency", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...baseDocument,
          clientVersion: 1,
          mutationId: "mutation-trashed-1234",
        }),
      }),
      env: { DB: db, DATA_BUCKET: {} },
      data: { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } },
      params: { id: "draft-concurrency" },
    } as any

    const res = await onRequestPut(ctx)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.code).toBe("DRAFT_TRASHED")
  })

  it("cleans an immutable R2 version when the D1 pointer write fails", async () => {
    const db = {
      prepare: vi.fn((query: string) => ({
        bind: vi.fn(() => ({
          first: vi.fn(async () => {
            if (query.includes("draft_save_receipts")) return null
            if (query.includes("UPDATE drafts SET")) throw new Error("D1 unavailable")
            if (query.includes("object_key = ?")) return null
            if (query.includes("FROM drafts WHERE id = ?")) {
              return { user_id: "user-1", document_version: 2, version: 1, trashed_at: null }
            }
            return null
          }),
          run: vi.fn(async () => {
            if (query.includes("UPDATE drafts SET")) throw new Error("D1 unavailable")
            return { meta: { changes: 1 } }
          }),
        })),
      })),
    } as unknown as D1Database
    const bucket = { put: vi.fn().mockResolvedValue(undefined), delete: vi.fn().mockResolvedValue(undefined) } as unknown as R2Bucket
    const response = await onRequestPut({
      request: new Request("https://example.com/api/drafts/draft-concurrency", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...baseDocument, clientVersion: 1, mutationId: "mutation-d1-failure-1234" }),
      }),
      env: { DB: db, DATA_BUCKET: bucket }, data: { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }, params: { id: "draft-concurrency" },
    } as any)

    expect(response.status).toBe(500)
    expect(bucket.delete).toHaveBeenCalledWith(expect.stringContaining("mutation-d1-failure-1234"))
  })
})
