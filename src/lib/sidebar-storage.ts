import { useState, useCallback, useEffect } from "react"
import type { DraftMeta } from "@/editor/document/repository"
import { useAuthStore } from "@/lib/auth-store"

const SIDEBAR_WIDTH_KEY = "underleaf:sidebar-width"
const SIDEBAR_FAVORITES_KEY = "underleaf:sidebar-favorites"
const SIDEBAR_TRASH_KEY = "underleaf:sidebar-trash"
const SIDEBAR_SECTIONS_KEY = "underleaf:sidebar-sections"

export const DEFAULT_SIDEBAR_WIDTH = 260
export const MIN_SIDEBAR_WIDTH = 220
export const MAX_SIDEBAR_WIDTH = 420

export const WORKSPACE_WIDTH_KEY = "underleaf:workspace-width"
export const DEFAULT_WORKSPACE_WIDTH = 512
export const MIN_WORKSPACE_WIDTH = 340
export const MAX_WORKSPACE_WIDTH = 1200

function getUserScopedKey(baseKey: string): string {
  try {
    const uid = useAuthStore.getState().effectiveUserId
    return uid ? `${baseKey}:${uid}` : baseKey
  } catch {
    return baseKey
  }
}

function mayReadLegacyLocalState(): boolean {
  try {
    return !useAuthStore.getState().user?.id
  } catch {
    return true
  }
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

export interface TrashedDraftMeta {
  id: string
  title: string
  updatedAt: number
  nodeCount: number
  deletedAt: number
}

function safeLocalStorageGet<T>(key: string, fallback: T): T {
  if (typeof localStorage === "undefined") return fallback
  try {
    const scopedKey = getUserScopedKey(key)
    const raw = localStorage.getItem(scopedKey)
      ?? (scopedKey !== key && mayReadLegacyLocalState() ? localStorage.getItem(key) : null)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function safeLocalStorageSet(key: string, value: unknown): void {
  if (typeof localStorage === "undefined") return
  try {
    const scopedKey = getUserScopedKey(key)
    localStorage.setItem(scopedKey, JSON.stringify(value))
  } catch {
    // ignore storage quota or private browsing errors
  }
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
  return safeLocalStorageGet<TrashedDraftMeta[]>(SIDEBAR_TRASH_KEY, [])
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

