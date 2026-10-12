import { describe, expect, it } from "vitest"
import { IMPORT_REVIEW_SCHEMA } from "./import"

describe("import review contract", () => {
  it("retains the selected destination and validates paginated native candidates", () => {
    const review = IMPORT_REVIEW_SCHEMA.safeParse({
      reviewId: "review-1",
      createdAt: "2026-10-12T11:00:00.000Z",
      converterVersion: "1",
      sourceDigest: "a".repeat(64),
      settingsDigest: `sha256:${"b".repeat(64)}`,
      expiresAt: "2026-10-12T12:00:00.000Z",
      target: { kind: "cloud", profile: "work", documentId: "doc-1" },
      candidate: { content: [{ id: "paragraph-1", type: "p", children: [{ text: "Imported" }] }], title: "Imported", publishing: {}, variables: [] },
      assets: [{ nodeId: "image-1", assetId: "asset-1", mimeType: "image/png", sha256: "a".repeat(64), bytes: new Uint8Array([1, 2, 3]) }],
      diagnostics: [],
      pagination: { offset: 0, limit: 20, totalItems: 1, hasMore: false },
    })

    expect(review.success).toBe(true)
    if (review.success) {
      expect(review.data.target).toEqual({ kind: "cloud", profile: "work", documentId: "doc-1" })
      expect(review.data.pagination).toEqual({ offset: 0, limit: 20, totalItems: 1, hasMore: false })
    }
  })

  it("rejects invalid page bounds and non-byte asset payloads", () => {
    const base = {
      reviewId: "review-1",
      createdAt: "2026-10-12T11:00:00.000Z",
      converterVersion: "1",
      sourceDigest: "a".repeat(64),
      settingsDigest: `sha256:${"b".repeat(64)}`,
      expiresAt: "2026-10-12T12:00:00.000Z",
      candidate: { content: [], title: "Imported", publishing: {}, variables: [] },
      assets: [],
      diagnostics: [],
    }
    expect(IMPORT_REVIEW_SCHEMA.safeParse({ ...base, pagination: { offset: -1, limit: 20, totalItems: 0, hasMore: false } }).success).toBe(false)
    expect(IMPORT_REVIEW_SCHEMA.safeParse({ ...base, sourceDigest: "sha256:source" }).success).toBe(false)
    expect(IMPORT_REVIEW_SCHEMA.safeParse({
      ...base,
      assets: [{ nodeId: "image-1", assetId: "asset-1", mimeType: "image/png", sha256: "a".repeat(64), bytes: [1, 2, 3] }],
    }).success).toBe(false)
  })
})
