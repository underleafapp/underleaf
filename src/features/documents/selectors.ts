import type { DraftMeta } from "@/editor/document/repository"

/** The sort modes shared by the home document grid and sidebar consumers. */
export type DraftSortOption =
  | "updated-desc"
  | "updated-asc"
  | "title-asc"
  | "title-desc"
  | "nodes-desc"
  | "nodes-asc"

/** URL/local-state friendly search state for document collections. */
export interface DraftSearchState {
  query: string
  sortBy: DraftSortOption
  includeTrashed?: boolean
}

export const DEFAULT_DRAFT_SEARCH_STATE: DraftSearchState = {
  query: "",
  sortBy: "updated-desc",
  includeTrashed: false,
}

const SORT_OPTIONS: readonly DraftSortOption[] = [
  "updated-desc",
  "updated-asc",
  "title-asc",
  "title-desc",
  "nodes-desc",
  "nodes-asc",
]

function draftTime(value: DraftMeta["updatedAt"]): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0
  const parsed = Date.parse(String(value))
  return Number.isFinite(parsed) ? parsed : 0
}

/** Convert untrusted URL/local state into a stable, typed selector input. */
export function normalizeDraftSearchState(value?: Partial<DraftSearchState> | null): DraftSearchState {
  const sortBy = value?.sortBy && SORT_OPTIONS.includes(value.sortBy) ? value.sortBy : DEFAULT_DRAFT_SEARCH_STATE.sortBy
  return {
    query: typeof value?.query === "string" ? value.query.trim() : "",
    sortBy,
    includeTrashed: value?.includeTrashed === true,
  }
}

/** Normalize metadata once before running collection selectors. */
export function normalizeDraftMetadata(draft: DraftMeta): DraftMeta {
  return {
    ...draft,
    title: typeof draft.title === "string" && draft.title.trim() ? draft.title : "Untitled",
    updatedAt: draftTime(draft.updatedAt),
    nodeCount: Number.isFinite(draft.nodeCount) ? Math.max(0, draft.nodeCount) : 0,
  }
}

function isTrashed(draft: DraftMeta): boolean {
  return draft.trashed === true || draft.isTrashed === true
}

function compareDrafts(a: DraftMeta, b: DraftMeta, sortBy: DraftSortOption): number {
  switch (sortBy) {
    case "updated-desc":
      return draftTime(b.updatedAt) - draftTime(a.updatedAt)
    case "updated-asc":
      return draftTime(a.updatedAt) - draftTime(b.updatedAt)
    case "title-asc":
      return a.title.localeCompare(b.title)
    case "title-desc":
      return b.title.localeCompare(a.title)
    case "nodes-desc":
      return (b.nodeCount || 0) - (a.nodeCount || 0)
    case "nodes-asc":
      return (a.nodeCount || 0) - (b.nodeCount || 0)
  }
}

/** Select a filtered, stably sorted view without mutating query data. */
export function selectDrafts(drafts: readonly DraftMeta[], input?: Partial<DraftSearchState> | null): DraftMeta[] {
  const state = normalizeDraftSearchState(input)
  const query = state.query.toLocaleLowerCase()
  return drafts
    .map(normalizeDraftMetadata)
    .filter((draft) => state.includeTrashed || !isTrashed(draft))
    .filter((draft) => !query || draft.title.toLocaleLowerCase().includes(query))
    .map((draft, index) => ({ draft, index }))
    .sort((a, b) => compareDrafts(a.draft, b.draft, state.sortBy) || a.index - b.index)
    .map(({ draft }) => draft)
}

export function selectPinnedDrafts(drafts: readonly DraftMeta[]): DraftMeta[] {
  return drafts.filter((draft) => draft.starred === true || draft.isPinned === true)
}

export function selectRecentDrafts(drafts: readonly DraftMeta[], pinnedIds: ReadonlySet<string>): DraftMeta[] {
  const pinned = drafts.filter((draft) => pinnedIds.has(draft.id))
  return pinned.length > 0 ? drafts.filter((draft) => !pinnedIds.has(draft.id)) : [...drafts]
}

export function selectTrashedDrafts(drafts: readonly DraftMeta[]): DraftMeta[] {
  return drafts.filter(isTrashed)
}
