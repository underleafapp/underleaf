import { describe, expect, it } from "vitest"
import type { DraftMeta } from "@/editor/document/repository"
import {
  normalizeDraftSearchState,
  normalizeDraftMetadata,
  selectDrafts,
  selectPinnedDrafts,
  selectRecentDrafts,
  selectTrashedDrafts,
} from "./selectors"

const drafts: DraftMeta[] = [
  { id: "a", title: "Beta", updatedAt: "2024-01-02" as unknown as number, nodeCount: 2 },
  { id: "b", title: "Alpha", updatedAt: 100, nodeCount: 5, starred: true },
  { id: "c", title: "Archive", updatedAt: 300, nodeCount: 1, trashed: true },
]

describe("document selectors", () => {
  it("normalizes search state and metadata", () => {
    expect(normalizeDraftSearchState({ query: "  alpha ", sortBy: "not-a-sort" as never })).toEqual({
      query: "alpha",
      sortBy: "updated-desc",
      includeTrashed: false,
    })
    expect(normalizeDraftMetadata({ id: "x", title: "", updatedAt: Number.NaN, nodeCount: -1 })).toMatchObject({
      title: "Untitled",
      updatedAt: 0,
      nodeCount: 0,
    })
  })

  it.each([
    ["title-asc", ["b", "a"]],
    ["title-desc", ["a", "b"]],
    ["nodes-desc", ["b", "a"]],
    ["nodes-asc", ["a", "b"]],
  ] as const)("sorts by %s", (sortBy, ids) => {
    expect(selectDrafts(drafts, { sortBy })).toMatchObject(ids.map((id) => ({ id })))
  })

  it("filters by title, excludes trash by default, and can include trash", () => {
    expect(selectDrafts(drafts, { query: "a" }).map((draft) => draft.id)).toEqual(["a", "b"])
    expect(selectDrafts(drafts, { includeTrashed: true }).map((draft) => draft.id)).toEqual(["a", "c", "b"])
  })

  it("selects pinned, recent, and trashed views", () => {
    const active = selectDrafts(drafts)
    expect(selectPinnedDrafts(active).map((draft) => draft.id)).toEqual(["b"])
    expect(selectRecentDrafts(active, new Set(["b"])).map((draft) => draft.id)).toEqual(["a"])
    expect(selectTrashedDrafts(drafts).map((draft) => draft.id)).toEqual(["c"])
  })
})
