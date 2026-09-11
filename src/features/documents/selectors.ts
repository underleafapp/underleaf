import { z } from "zod"
import type { DraftMeta } from "@/editor/document/repository"

/** The sort modes shared by home, sidebar, and trash views. */
export const DRAFT_SORT_OPTIONS = [
  "updated-desc",
  "updated-asc",
  "title-asc",
  "title-desc",
  "nodes-desc",
  "nodes-asc",
] as const

export type DraftSortOption = (typeof DRAFT_SORT_OPTIONS)[number]

/**
 * Canonical, URL-safe state for draft collection selectors.
 *
 * `includeTrashed` and `trashedOnly` are kept separate so callers can express
 * the active list, the trash list, and an all-documents administrative view.
 */
export const DRAFT_SEARCH_STATE_SCHEMA = z.object({
  query: z.string().trim().max(200).default(""),
  sortBy: z.enum(DRAFT_SORT_OPTIONS).default("updated-desc"),
  includeTrashed: z.boolean().default(false),
  trashedOnly: z.boolean().default(false),
  starredOnly: z.boolean().default(false),
  folderId: z.string().trim().max(200).nullable().default(null),
  updatedAfter: z.number().finite().nonnegative().nullable().default(null),
  updatedBefore: z.number().finite().nonnegative().nullable().default(null),
}).superRefine((state, context) => {
  if (state.updatedAfter !== null && state.updatedBefore !== null && state.updatedAfter > state.updatedBefore) {
    context.addIssue({ code: "custom", path: ["updatedAfter"], message: "updatedAfter must not be after updatedBefore" })
  }
})

export type DraftSearchState = z.infer<typeof DRAFT_SEARCH_STATE_SCHEMA>

export const DEFAULT_DRAFT_SEARCH_STATE: DraftSearchState = {
  query: "",
  sortBy: "updated-desc",
  includeTrashed: false,
  trashedOnly: false,
  starredOnly: false,
  folderId: null,
  updatedAfter: null,
  updatedBefore: null,
}

type DraftMetaWithFolder = DraftMeta & {
  folderId?: string | null
  folder?: string | null
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>
  return {}
}

function searchInput(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && "entries" in value && typeof value.entries === "function") {
    return Object.fromEntries((value as URLSearchParams).entries())
  }
  if (value && typeof value === "object" && "searchParams" in value) {
    const params = (value as URL).searchParams
    if (params && typeof params.entries === "function") return Object.fromEntries(params.entries())
  }
  return asRecord(value)
}

function firstValue(record: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) {
    if (record[key] !== undefined) return record[key]
  }
  return undefined
}

function parseBoolean(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value
  if (typeof value === "number") return value === 1 ? true : value === 0 ? false : undefined
  if (typeof value !== "string") return undefined
  const normalized = value.trim().toLowerCase()
  if (["true", "1", "yes", "on"].includes(normalized)) return true
  if (["false", "0", "no", "off"].includes(normalized)) return false
  return undefined
}

function parseDateBoundary(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null
  const parsed = typeof value === "number"
    ? value
    : typeof value === "string"
      ? /^\d+$/.test(value.trim()) ? Number(value) : Date.parse(value)
      : Number.NaN
  return Number.isFinite(parsed) ? Math.max(0, parsed) : null
}

function parseTrashFlags(record: Record<string, unknown>): { includeTrashed: boolean; trashedOnly: boolean } {
  const rawMode = firstValue(record, "trash", "trashed")
  if (typeof rawMode === "string") {
    const mode = rawMode.trim().toLowerCase()
    if (["only", "trashed", "trash"].includes(mode)) return { includeTrashed: true, trashedOnly: true }
    if (["all", "include"].includes(mode)) return { includeTrashed: true, trashedOnly: false }
    if (["active", "exclude", "not-trashed"].includes(mode)) return { includeTrashed: false, trashedOnly: false }
  }
  const includeTrashed = parseBoolean(firstValue(record, "includeTrashed", "include_trash")) ?? false
  const trashedOnly = parseBoolean(firstValue(record, "trashedOnly", "trashOnly")) ?? false
  return { includeTrashed: includeTrashed || trashedOnly, trashedOnly }
}

/** Convert untrusted route/query/local state into one validated selector input. */
export function normalizeDraftSearchState(value?: unknown): DraftSearchState {
  const record = searchInput(value)
  const trash = parseTrashFlags(record)
  const rawSort = firstValue(record, "sortBy", "sort")
  const sortBy = typeof rawSort === "string" && (DRAFT_SORT_OPTIONS as readonly string[]).includes(rawSort)
    ? rawSort
    : DEFAULT_DRAFT_SEARCH_STATE.sortBy
  const rawQuery = firstValue(record, "query", "q")
  const query = typeof rawQuery === "string" ? rawQuery.trim().slice(0, 200) : ""
  const rawFolder = firstValue(record, "folderId", "folder")
  const folderId = typeof rawFolder === "string" && rawFolder.trim()
    ? rawFolder.trim().slice(0, 200)
    : null
  const candidate = {
    query,
    sortBy,
    ...trash,
    starredOnly: parseBoolean(firstValue(record, "starredOnly", "starred", "favoritesOnly")) ?? false,
    folderId,
    updatedAfter: parseDateBoundary(firstValue(record, "updatedAfter", "dateFrom", "from")),
    updatedBefore: parseDateBoundary(firstValue(record, "updatedBefore", "dateTo", "to")),
  }
  const parsed = DRAFT_SEARCH_STATE_SCHEMA.safeParse(candidate)
  if (parsed.success) return parsed.data

  // Contradictory date bounds and malformed values should never make a route
  // unusable. Drop only the invalid date range and preserve other valid state.
  const fallback = DRAFT_SEARCH_STATE_SCHEMA.safeParse({ ...candidate, updatedAfter: null, updatedBefore: null })
  return fallback.success ? fallback.data : DEFAULT_DRAFT_SEARCH_STATE
}

/** Explicit alias for route adapters that parse URL search state. */
export const parseDraftSearchState = normalizeDraftSearchState

function draftTime(value: DraftMeta["updatedAt"]): number {
  if (typeof value === "number") return Number.isFinite(value) ? Math.max(0, value) : 0
  const parsed = Date.parse(String(value))
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0
}

const normalizedMetadataCache = new WeakMap<object, DraftMeta>()

/** Normalize metadata once; query data is immutable and safe to cache by identity. */
export function normalizeDraftMetadata(draft: DraftMeta): DraftMeta {
  const cached = normalizedMetadataCache.get(draft as object)
  if (cached) return cached
  const source = draft as DraftMetaWithFolder
  const normalized = {
    ...draft,
    title: typeof draft.title === "string" && draft.title.trim() ? draft.title.trim() : "Untitled",
    updatedAt: draftTime(draft.updatedAt),
    nodeCount: Number.isFinite(draft.nodeCount) ? Math.max(0, draft.nodeCount) : 0,
    ...(source.folderId !== undefined ? { folderId: source.folderId } : {}),
    ...(source.folder !== undefined ? { folder: source.folder } : {}),
  } as DraftMeta
  normalizedMetadataCache.set(draft as object, normalized)
  return normalized
}

function isTrashed(draft: DraftMeta): boolean {
  return draft.trashed === true || draft.isTrashed === true
}

function isStarred(draft: DraftMeta): boolean {
  return draft.starred === true || draft.isPinned === true
}

function folderIdOf(draft: DraftMeta): string | null {
  const source = draft as DraftMetaWithFolder
  return source.folderId ?? source.folder ?? null
}

function compareDrafts(a: DraftMeta, b: DraftMeta, sortBy: DraftSortOption): number {
  switch (sortBy) {
    case "updated-desc":
      return b.updatedAt - a.updatedAt
    case "updated-asc":
      return a.updatedAt - b.updatedAt
    case "title-asc":
      return a.title.localeCompare(b.title)
    case "title-desc":
      return b.title.localeCompare(a.title)
    case "nodes-desc":
      return b.nodeCount - a.nodeCount
    case "nodes-asc":
      return a.nodeCount - b.nodeCount
  }
}

const selectionCache = new WeakMap<object, Map<string, DraftMeta[]>>()
const normalizedListCache = new WeakMap<object, DraftMeta[]>()

function normalizedDraftList(drafts: readonly DraftMeta[]): DraftMeta[] {
  const cached = normalizedListCache.get(drafts as object)
  if (cached) return cached
  const result = drafts.map(normalizeDraftMetadata)
  normalizedListCache.set(drafts as object, result)
  return result
}

/** Select a filtered, stably sorted view without mutating query data. */
export function selectDrafts(drafts: readonly DraftMeta[], input?: unknown): DraftMeta[] {
  const state = normalizeDraftSearchState(input)
  const key = JSON.stringify(state)
  const cachedByState = selectionCache.get(drafts as object)
  const cached = cachedByState?.get(key)
  if (cached) return cached

  const query = state.query.toLocaleLowerCase()
  const selected = normalizedDraftList(drafts)
    .map((draft, index) => ({ draft, index }))
    .filter(({ draft }) => state.trashedOnly ? isTrashed(draft) : state.includeTrashed || !isTrashed(draft))
    .filter(({ draft }) => !state.starredOnly || isStarred(draft))
    .filter(({ draft }) => state.folderId === null || folderIdOf(draft) === state.folderId)
    .filter(({ draft }) => state.updatedAfter === null || draft.updatedAt >= state.updatedAfter)
    .filter(({ draft }) => state.updatedBefore === null || draft.updatedAt <= state.updatedBefore)
    .filter(({ draft }) => {
      if (!query) return true
      const haystack = `${draft.title} ${draft.previewText ?? ""}`.toLocaleLowerCase()
      return haystack.includes(query)
    })
    .sort((a, b) => compareDrafts(a.draft, b.draft, state.sortBy) || a.draft.id.localeCompare(b.draft.id) || a.index - b.index)
    .map(({ draft }) => draft)

  const stateCache = cachedByState ?? new Map<string, DraftMeta[]>()
  stateCache.set(key, selected)
  selectionCache.set(drafts as object, stateCache)
  return selected
}

export function selectPinnedDrafts(drafts: readonly DraftMeta[]): DraftMeta[] {
  return normalizedDraftList(drafts).filter(isStarred)
}

export function selectRecentDrafts(drafts: readonly DraftMeta[], pinnedIds: ReadonlySet<string>): DraftMeta[] {
  const normalized = normalizedDraftList(drafts)
  const pinned = normalized.some((draft) => pinnedIds.has(draft.id))
  return pinned ? normalized.filter((draft) => !pinnedIds.has(draft.id)) : [...normalized]
}

export function selectTrashedDrafts(drafts: readonly DraftMeta[]): DraftMeta[] {
  return normalizedDraftList(drafts).filter(isTrashed)
}
