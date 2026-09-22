import { describe, expect, it } from "vitest"

import {
  DRAFT_META_SCHEMA,
  deriveDraftPreviewText,
  draftMetaFromDocument,
  mapDraftMeta,
} from "./draft-meta"

const document = {
  version: 2 as const,
  schemaRevision: 2 as const,
  id: "draft-1",
  title: "Research notes",
  content: [
    { id: "heading", type: "h1", children: [{ text: "Introduction" }] },
    { id: "body", type: "p", children: [{ text: "A useful result." }] },
  ],
  variables: [],
  publishing: {},
  createdAt: "2026-09-01T00:00:00.000Z",
  updatedAt: "2026-09-02T12:30:00.000Z",
}

describe("DraftMeta contract", () => {
  it("maps API metadata and normalizes date strings without leaking unknown fields", () => {
    expect(mapDraftMeta({
      id: "draft-1",
      title: "Research notes",
      updatedAt: "2026-09-02T12:30:00.000Z",
      nodeCount: 2,
      version: 4,
      futureField: "ignored",
    })).toEqual({
      id: "draft-1",
      title: "Research notes",
      updatedAt: Date.parse("2026-09-02T12:30:00.000Z"),
      nodeCount: 2,
      version: 4,
    })
  })

  it("derives one preview and consistent node/date/version fields from V2 documents", () => {
    const meta = draftMetaFromDocument(document, { version: 8, trashed: false })
    expect(meta).toMatchObject({
      id: "draft-1",
      title: "Research notes",
      updatedAt: Date.parse(document.updatedAt),
      nodeCount: 2,
      version: 8,
      trashed: false,
      previewText: "Introduction · A useful result.",
    })
    expect(DRAFT_META_SCHEMA.parse(meta)).toEqual(meta)
  })

  it("rejects unusable identities and bounds preview text", () => {
    expect(mapDraftMeta({ title: "No id", updatedAt: 0, nodeCount: 1 })).toBeNull()
    expect(deriveDraftPreviewText([{ children: [{ text: "x".repeat(500) }] }], 32)).toHaveLength(32)
    expect(mapDraftMeta({ id: "draft-1", updatedAt: -1, nodeCount: -2 })).toMatchObject({
      updatedAt: 0,
      nodeCount: 0,
    })
  })

  it("normalizes optional flags and nullable timestamps without leaking invalid values", () => {
    expect(mapDraftMeta({
      id: "draft-1",
      updatedAt: 0,
      nodeCount: 0,
      starred: true,
      isTrashed: false,
      starredAt: -10,
      trashedAt: null,
      deletedAt: -20,
      previewText: "preview",
    })).toMatchObject({
      starred: true,
      isTrashed: false,
      starredAt: 0,
      trashedAt: null,
      deletedAt: 0,
      previewText: "preview",
    })
  })
})
