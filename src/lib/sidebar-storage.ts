import { useState, useCallback, useEffect } from "react"
import { mapDraftMeta, type DraftMeta } from "@/editor/document/repository"
import { useAuthStore } from "@/lib/auth-store"

const SIDEBAR_WIDTH_KEY = "underleaf:sidebar-width"
const SIDEBAR_FAVORITES_KEY = "underleaf:sidebar-favorites"
const SIDEBAR_TRASH_KEY = "underleaf:sidebar-trash"
const SIDEBAR_SECTIONS_KEY = "underleaf:sidebar-sections"
const SIDEBAR_VISIBILITY_KEY = "underleaf:show-home-sidebar"
const SIDEBAR_STORAGE_MIGRATION_KEY = "underleaf:sidebar-storage:migration"
const SIDEBAR_STORAGE_VERSION = "v2"

export const DEFAULT_SIDEBAR_WIDTH = 260
export const MIN_SIDEBAR_WIDTH = 220
export const MAX_SIDEBAR_WIDTH = 420

export const WORKSPACE_WIDTH_KEY = "underleaf:workspace-width"
export const DEFAULT_WORKSPACE_WIDTH = 512
export const MIN_WORKSPACE_WIDTH = 340
export const MAX_WORKSPACE_WIDTH = 1200

export type SidebarStorageScope =
  | { kind: "account"; id: string }
  | { kind: "anonymous"; id: string }

/** Resolve identity once at the storage boundary; consumers never build keys. */
export function resolveSidebarStorageScope(): SidebarStorageScope {
  try {
    const state = useAuthStore.getState()
    if (state.user?.id) return { kind: "account", id: state.user.id }
    return { kind: "anonymous", id: state.effectiveUserId || "anonymous" }
  } catch {
    return { kind: "anonymous", id: "anonymous" }
  }
}

function scopedKey(baseKey: string, scope: SidebarStorageScope): string {
  return `${baseKey}:${SIDEBAR_STORAGE_VERSION}:${scope.kind}:${scope.id}`
}

function migrateLegacyValue(baseKey: string, scope: SidebarStorageScope): string | null {
  if (typeof localStorage === "undefined") return null
  try {
    const scoped = scopedKey(baseKey, scope)
    if (localStorage.getItem(scoped) !== null) return localStorage.getItem(scoped)
    const legacyScoped = localStorage.getItem(`${baseKey}:${scope.id}`)
    if (legacyScoped !== null) {
      localStorage.setItem(scoped, legacyScoped)
      return legacyScoped
    }
    if (scope.kind !== "anonymous") return null
    const marker = localStorage.getItem(SIDEBAR_STORAGE_MIGRATION_KEY)
    const legacy = localStorage.getItem(baseKey)
    if (marker !== SIDEBAR_STORAGE_VERSION && legacy !== null) {
      localStorage.setItem(scoped, legacy)
      localStorage.setItem(SIDEBAR_STORAGE_MIGRATION_KEY, SIDEBAR_STORAGE_VERSION)
      return legacy
    }
    if (marker !== SIDEBAR_STORAGE_VERSION) {
      localStorage.setItem(SIDEBAR_STORAGE_MIGRATION_KEY, SIDEBAR_STORAGE_VERSION)
    }
  } catch {
    // Private browsing and quota failures fall back to the in-memory default.
  }
  return null
}

export interface SidebarStorageRepository {
  readonly scope: SidebarStorageScope
  read<T>(baseKey: string, fallback: T): T
  write(baseKey: string, value: unknown): void
}

/** Versioned repository for sidebar state, including the one-time v1 migration. */
export function createSidebarStorageRepository(scope = resolveSidebarStorageScope()): SidebarStorageRepository {
  return {
    scope,
    read<T>(baseKey: string, fallback: T): T {
      if (typeof localStorage === "undefined") return fallback
      try {
        const raw = localStorage.getItem(scopedKey(baseKey, scope))
          ?? migrateLegacyValue(baseKey, scope)
        return raw === null ? fallback : JSON.parse(raw) as T
      } catch {
        return fallback
      }
    },
    write(baseKey: string, value: unknown): void {
      if (typeof localStorage === "undefined") return
      try {
        localStorage.setItem(scopedKey(baseKey, scope), JSON.stringify(value))
      } catch {
        // ignore storage quota or private browsing errors
      }
    },
  }
}

function getRepository(): SidebarStorageRepository {
  return createSidebarStorageRepository()
}

export function useSidebarWidth() {
  const [width, setWidthState] = useState<number>(() => getSidebarWidth())

  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === SIDEBAR_WIDTH_KEY) {
        setWidthState(getSidebarWidth())
      }
    }
    window.addEventListener("storage", handleStorage)
    return () => window.removeEventListener("storage", handleStorage)
  }, [])

  const setWidth = useCallback((newWidth: number) => {
    setSidebarWidth(newWidth)
    setWidthState(newWidth)
  }, [])

  return [width, setWidth] as const
}

export function useWorkspaceWidth() {
  const [width, setWidthState] = useState<number>(() => getWorkspaceWidth())

  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === WORKSPACE_WIDTH_KEY) {
        setWidthState(getWorkspaceWidth())
      }
    }
    window.addEventListener("storage", handleStorage)
    return () => window.removeEventListener("storage", handleStorage)
  }, [])

  const setWidth = useCallback((newWidth: number) => {
    setWorkspaceWidth(newWidth)
    setWidthState(newWidth)
  }, [])

  return [width, setWidth] as const
}

export const LEFT_WORKSPACE_WIDTH_KEY = "underleaf:left-workspace-width"

export function useLeftWorkspaceWidth() {
  const [width, setWidthState] = useState<number>(() => getLeftWorkspaceWidth())

  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === LEFT_WORKSPACE_WIDTH_KEY) {
        setWidthState(getLeftWorkspaceWidth())
      }
    }
    window.addEventListener("storage", handleStorage)
    return () => window.removeEventListener("storage", handleStorage)
  }, [])

  const setWidth = useCallback((newWidth: number) => {
    setLeftWorkspaceWidth(newWidth)
    setWidthState(newWidth)
  }, [])

  return [width, setWidth] as const
}

export type TrashedDraftMeta = Pick<DraftMeta, "id" | "title" | "updatedAt" | "nodeCount"> & {
  deletedAt: number
}

function safeLocalStorageGet<T>(key: string, fallback: T): T {
  return getRepository().read(key, fallback)
}

function safeLocalStorageSet(key: string, value: unknown): void {
  getRepository().write(key, value)
}

// ---------------- Width ----------------
export function getSidebarWidth(): number {
  if (typeof localStorage === "undefined") return DEFAULT_SIDEBAR_WIDTH
  try {
    const stored = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY))
    if (Number.isFinite(stored) && stored >= MIN_SIDEBAR_WIDTH && stored <= MAX_SIDEBAR_WIDTH) {
      return stored
    }
  } catch {
    // fallback
  }
  return DEFAULT_SIDEBAR_WIDTH
}

export function setSidebarWidth(width: number): void {
  if (typeof localStorage === "undefined") return
  try {
    const clamped = Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, Math.round(width)))
    localStorage.setItem(SIDEBAR_WIDTH_KEY, String(clamped))
  } catch {
    // ignore
  }
}

export function getWorkspaceWidth(): number {
  if (typeof localStorage === "undefined") return DEFAULT_WORKSPACE_WIDTH
  try {
    const stored = Number(localStorage.getItem(WORKSPACE_WIDTH_KEY))
    if (Number.isFinite(stored) && stored >= MIN_WORKSPACE_WIDTH && stored <= MAX_WORKSPACE_WIDTH) {
      return stored
    }
  } catch {
    // fallback
  }
  return DEFAULT_WORKSPACE_WIDTH
}

export function setWorkspaceWidth(width: number): void {
  if (typeof localStorage === "undefined") return
  try {
    const clamped = Math.min(MAX_WORKSPACE_WIDTH, Math.max(MIN_WORKSPACE_WIDTH, Math.round(width)))
    localStorage.setItem(WORKSPACE_WIDTH_KEY, String(clamped))
  } catch {
    // ignore
  }
}

export function getLeftWorkspaceWidth(): number {
  if (typeof localStorage === "undefined") return DEFAULT_WORKSPACE_WIDTH
  try {
    const stored = Number(localStorage.getItem(LEFT_WORKSPACE_WIDTH_KEY))
    if (Number.isFinite(stored) && stored >= MIN_WORKSPACE_WIDTH && stored <= MAX_WORKSPACE_WIDTH) {
      return stored
    }
  } catch {
    // fallback
  }
  return DEFAULT_WORKSPACE_WIDTH
}

export function setLeftWorkspaceWidth(width: number): void {
  if (typeof localStorage === "undefined") return
  try {
    const clamped = Math.min(MAX_WORKSPACE_WIDTH, Math.max(MIN_WORKSPACE_WIDTH, Math.round(width)))
    localStorage.setItem(LEFT_WORKSPACE_WIDTH_KEY, String(clamped))
  } catch {
    // ignore
  }
}

// ---------------- Favorites ----------------
export function getPinnedDraftIds(): string[] {
  return safeLocalStorageGet<string[]>(SIDEBAR_FAVORITES_KEY, [])
}

export function isDraftPinned(id: string): boolean {
  const ids = getPinnedDraftIds()
  return ids.includes(id)
}

export function setDraftPinned(id: string, pinned: boolean): void {
  const ids = new Set(getPinnedDraftIds())
  if (pinned) {
    ids.add(id)
  } else {
    ids.delete(id)
  }
  safeLocalStorageSet(SIDEBAR_FAVORITES_KEY, Array.from(ids))
}

export function toggleDraftPinned(id: string): boolean {
  const ids = new Set(getPinnedDraftIds())
  const willPin = !ids.has(id)
  if (willPin) {
    ids.add(id)
  } else {
    ids.delete(id)
  }
  safeLocalStorageSet(SIDEBAR_FAVORITES_KEY, Array.from(ids))
  return willPin
}

// ---------------- Trash ----------------
export function getTrashedDrafts(): TrashedDraftMeta[] {
  const raw = safeLocalStorageGet<unknown>(SIDEBAR_TRASH_KEY, [])
  const stored = Array.isArray(raw) ? raw : []
  return stored.flatMap((entry): TrashedDraftMeta[] => {
    const mapped = mapDraftMeta(entry)
    if (!mapped || !entry || typeof entry !== "object" || typeof (entry as { deletedAt?: unknown }).deletedAt !== "number") return []
    return [{ ...mapped, deletedAt: Math.max(0, (entry as { deletedAt: number }).deletedAt) }]
  })
}

export function isDraftTrashed(id: string): boolean {
  const trashed = getTrashedDrafts()
  return trashed.some(d => d.id === id)
}

export function moveToTrash(draft: DraftMeta): void {
  // Remove from favorites if pinned
  setDraftPinned(draft.id, false)
  const trashed = getTrashedDrafts().filter(d => d.id !== draft.id)
  trashed.unshift({
    id: draft.id,
    title: draft.title || "Untitled",
    updatedAt: draft.updatedAt,
    nodeCount: draft.nodeCount,
    deletedAt: Date.now(),
  })
  safeLocalStorageSet(SIDEBAR_TRASH_KEY, trashed)
}

export function restoreFromTrash(id: string): TrashedDraftMeta | null {
  const trashed = getTrashedDrafts()
  const target = trashed.find(d => d.id === id) || null
  if (target) {
    const remaining = trashed.filter(d => d.id !== id)
    safeLocalStorageSet(SIDEBAR_TRASH_KEY, remaining)
  }
  return target
}

export function removeFromTrash(id: string): void {
  const trashed = getTrashedDrafts().filter(d => d.id !== id)
  safeLocalStorageSet(SIDEBAR_TRASH_KEY, trashed)
}

export function emptyTrash(): string[] {
  const trashed = getTrashedDrafts()
  const ids = trashed.map(d => d.id)
  safeLocalStorageSet(SIDEBAR_TRASH_KEY, [])
  return ids
}

// ---------------- Section Accordions ----------------
export function getSectionState(sectionKey: string, defaultOpen = true): boolean {
  const state = safeLocalStorageGet<Record<string, boolean>>(SIDEBAR_SECTIONS_KEY, {})
  return state[sectionKey] ?? defaultOpen
}

export function setSectionState(sectionKey: string, open: boolean): void {
  const state = safeLocalStorageGet<Record<string, boolean>>(SIDEBAR_SECTIONS_KEY, {})
  state[sectionKey] = open
  safeLocalStorageSet(SIDEBAR_SECTIONS_KEY, state)
}

export function getSidebarVisibility(defaultVisible = true): boolean {
  return safeLocalStorageGet<boolean>(SIDEBAR_VISIBILITY_KEY, defaultVisible)
}

export function setSidebarVisibility(visible: boolean): void {
  safeLocalStorageSet(SIDEBAR_VISIBILITY_KEY, visible)
}
