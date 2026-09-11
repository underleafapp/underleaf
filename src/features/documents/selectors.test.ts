import { describe, expect, it } from "vitest"
import type { DraftMeta } from "@/editor/document/repository"
import {
  DEFAULT_DRAFT_SEARCH_STATE,
  DRAFT_SEARCH_STATE_SCHEMA,
  normalizeDraftMetadata,
  normalizeDraftSearchState,
  parseDraftSearchState,
  selectDrafts,
  selectPinnedDrafts,
  selectRecentDrafts,
  selectTrashedDrafts,
} from "./selectors"

type DraftFixture = DraftMeta & { folderId?: string | null }

const drafts: DraftFixture[] = [
  { id: "a", title: "Beta", updatedAt: 200, nodeCount: 2, folderId: "project-a", previewText: "Quarterly report" },
  { id: "b", title: "Alpha", updatedAt: 100, nodeCount: 5, starred: true, folderId: "project-b" },
  { id: "c", title: "Archive", updatedAt: 300, nodeCount: 1, trashed: true, folderId: "project-a" },
  { id: "d", title: "Gamma", updatedAt: 100, nodeCount: 5, isPinned: true, folderId: null },
  { id: "e", title: "  ", updatedAt: 0, nodeCount: 0, previewText: "Empty note" },
]

const ids = (result: readonly DraftMeta[]) => result.map((draft) => draft.id)

describe("document selectors", () => {
  it("normalizes valid state and metadata through the shared schema", () => {
    expect(normalizeDraftSearchState({ query: "  alpha ", sortBy: "title-asc", starredOnly: true })).toEqual({
      ...DEFAULT_DRAFT_SEARCH_STATE,
      query: "alpha",
      sortBy: "title-asc",
      starredOnly: true,
    })
    expect(DRAFT_SEARCH_STATE_SCHEMA.safeParse(DEFAULT_DRAFT_SEARCH_STATE).success).toBe(true)
    expect(normalizeDraftMetadata({ id: "x", title: "", updatedAt: Number.NaN, nodeCount: -1 })).toMatchObject({
      title: "Untitled",
      updatedAt: 0,
      nodeCount: 0,
    })
  })

  it.each([
    ["updated-desc", ["c", "a", "b", "d", "e"]],
    ["updated-asc", ["e", "b", "d", "a", "c"]],
    ["title-asc", ["b", "c", "a", "d", "e"]],
    ["title-desc", ["e", "d", "a", "c", "b"]],
    ["nodes-desc", ["b", "d", "a", "c", "e"]],
    ["nodes-asc", ["e", "c", "a", "b", "d"]],
  ] as const)("sorts by %s with deterministic id tie-breaks", (sortBy, expected) => {
    expect(ids(selectDrafts(drafts, { sortBy, includeTrashed: true }))).toEqual(expected)
  })

  it.each([
    [{}, ["a", "b", "d", "e"]],
    [{ query: "quarterly" }, ["a"]],
    [{ query: "EMPTY NOTE" }, ["e"]],
    [{ starredOnly: true }, ["b", "d"]],
    [{ includeTrashed: true }, ["c", "a", "b", "d", "e"]],
    [{ trashedOnly: true }, ["c"]],
    [{ folderId: "project-a" }, ["a"]],
    [{ folderId: "project-a", includeTrashed: true }, ["c", "a"]],
    [{ updatedAfter: 150 }, ["a"]],
    [{ updatedBefore: 100 }, ["b", "d", "e"]],
    [{ updatedAfter: 50, updatedBefore: 150 }, ["b", "d"]],
  ] as const)("filters with %j", (state, expected) => {
    expect(ids(selectDrafts(drafts, state))).toEqual(expected)
  })

  it("accepts URL state aliases and rejects malformed values safely", () => {
    const params = new URLSearchParams({
      q: " alpha ",
      sort: "not-a-sort",
      starredOnly: "true",
      trash: "only",
      folder: " project-a ",
      dateFrom: "not-a-date",
      dateTo: "2024-01-02",
    })
    expect(parseDraftSearchState(params)).toEqual({
      ...DEFAULT_DRAFT_SEARCH_STATE,
      query: "alpha",
      starredOnly: true,
      includeTrashed: true,
      trashedOnly: true,
      folderId: "project-a",
      updatedBefore: Date.parse("2024-01-02"),
    })
    expect(normalizeDraftSearchState({ sortBy: "invalid", includeTrashed: "wat", updatedAfter: 100, updatedBefore: 10 })).toEqual({
      ...DEFAULT_DRAFT_SEARCH_STATE,
      updatedAfter: null,
      updatedBefore: null,
    })
  })

  it("memoizes normalized metadata and repeated selections without mutating input", () => {
    const first = selectDrafts(drafts, { sortBy: "title-asc" })
    const second = selectDrafts(drafts, { sortBy: "title-asc" })
    expect(second).toBe(first)
    expect(normalizeDraftMetadata(drafts[0])).toBe(normalizeDraftMetadata(drafts[0]))
    expect(drafts.map((draft) => draft.id)).toEqual(["a", "b", "c", "d", "e"])
  })

  it("selects pinned, recent, and trashed views from the same normalized metadata", () => {
    const active = selectDrafts(drafts)
    expect(ids(selectPinnedDrafts(active))).toEqual(["b", "d"])
    expect(ids(selectRecentDrafts(active, new Set(["b", "d"])))).toEqual(["a", "e"])
    expect(ids(selectTrashedDrafts(drafts))).toEqual(["c"])
  })
})
