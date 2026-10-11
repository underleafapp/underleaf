import { useState, useCallback, useEffect } from "react"
import { mapDraftMeta, type DraftMeta } from "@/editor/document/repository"
import { useAuthStore } from "@/lib/auth-store"
import { createStoragePort, type StoragePort } from "@/lib/browser-ports"

const SIDEBAR_WIDTH_KEY = "underleaf:sidebar-width"
const WORKSPACE_WIDTH_KEY = "underleaf:workspace-width"
const LEFT_WORKSPACE_WIDTH_KEY = "underleaf:left-workspace-width"
const SIDEBAR_FAVORITES_KEY = "underleaf:sidebar-favorites"
const SIDEBAR_TRASH_KEY = "underleaf:sidebar-trash"
const SIDEBAR_SECTIONS_KEY = "underleaf:sidebar-sections"
const SIDEBAR_VISIBILITY_KEY = "underleaf:show-home-sidebar"
const SIDEBAR_STORAGE_MIGRATION_KEY = "underleaf:sidebar-storage:migration"
const SIDEBAR_STORAGE_VERSION = "v2"

export const DEFAULT_SIDEBAR_WIDTH = 260
export const MIN_SIDEBAR_WIDTH = 220
export const MAX_SIDEBAR_WIDTH = 420

export const DEFAULT_WORKSPACE_WIDTH = 400
export const DEFAULT_LEFT_WORKSPACE_WIDTH = 340
export const MIN_WORKSPACE_WIDTH = 340
export const MAX_WORKSPACE_WIDTH = 1200

export type SidebarStorageScope =
  | { kind: "account"; id: string }
  | { kind: "anonymous"; id: string }

export type TrashedDraftMeta = Pick<DraftMeta, "id" | "title" | "updatedAt" | "nodeCount"> & {
  deletedAt: number
}

/** Resolve identity once at the storage boundary; callers never construct keys. */
export function resolveSidebarStorageScope(): SidebarStorageScope {
  try {
    const state = useAuthStore.getState()
    if (state.user?.id) return { kind: "account", id: state.user.id }
    return { kind: "anonymous", id: state.effectiveUserId || "anonymous" }
  } catch {
    return { kind: "anonymous", id: "anonymous" }
  }
}

type SidebarStorageValues = {
  sidebarWidth: number
  workspaceWidth: number
  leftWorkspaceWidth: number
  pinnedDraftIds: string[]
  trashedDrafts: TrashedDraftMeta[]
  sectionState: Record<string, boolean>
  sidebarVisibility: boolean
}

type SidebarStorageKey<Name extends keyof SidebarStorageValues> = {
  readonly name: Name
  readonly legacyKey: string
  readonly decode: (raw: string) => SidebarStorageValues[Name] | null
}

const STORAGE_KEY_NAMES = [
  "sidebarWidth",
  "workspaceWidth",
  "leftWorkspaceWidth",
  "pinnedDraftIds",
  "trashedDrafts",
  "sectionState",
  "sidebarVisibility",
] as const satisfies readonly (keyof SidebarStorageValues)[]

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

function parseFiniteNumber(raw: string): number | null {
  const parsed = parseJson(raw)
  const value = typeof parsed === "number" ? parsed : typeof parsed === "string" ? Number(parsed) : Number.NaN
  return Number.isFinite(value) ? value : null
}

function parseBoolean(raw: string): boolean | null {
  const parsed = parseJson(raw)
  return typeof parsed === "boolean" ? parsed : null
}

function parsePinnedDraftIds(raw: string): string[] | null {
  const parsed = parseJson(raw)
  if (!Array.isArray(parsed) || !parsed.every((id): id is string => typeof id === "string" && id.length > 0)) return null
  return Array.from(new Set(parsed))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value))
}

function parseSectionState(raw: string): Record<string, boolean> | null {
  const parsed = parseJson(raw)
  if (!isRecord(parsed)) return null
  const result: Record<string, boolean> = {}
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value !== "boolean") return null
    result[key] = value
  }
  return result
}

function parseTrashedDrafts(raw: string): TrashedDraftMeta[] | null {
  const parsed = parseJson(raw)
  if (!Array.isArray(parsed)) return null

  const drafts: TrashedDraftMeta[] = []
  for (const entry of parsed) {
    const mapped = mapDraftMeta(entry)
    if (!mapped || !isRecord(entry)) continue
    const deletedAt = entry.deletedAt
    if (typeof deletedAt !== "number" || !Number.isFinite(deletedAt)) continue
    drafts.push({ id: mapped.id, title: mapped.title, updatedAt: mapped.updatedAt, nodeCount: mapped.nodeCount, deletedAt: Math.max(0, deletedAt) })
  }
  return drafts
}

const STORAGE_KEYS = {
  sidebarWidth: { name: "sidebarWidth", legacyKey: SIDEBAR_WIDTH_KEY, decode: parseFiniteNumber },
  workspaceWidth: { name: "workspaceWidth", legacyKey: WORKSPACE_WIDTH_KEY, decode: parseFiniteNumber },
  leftWorkspaceWidth: { name: "leftWorkspaceWidth", legacyKey: LEFT_WORKSPACE_WIDTH_KEY, decode: parseFiniteNumber },
  pinnedDraftIds: { name: "pinnedDraftIds", legacyKey: SIDEBAR_FAVORITES_KEY, decode: parsePinnedDraftIds },
  trashedDrafts: { name: "trashedDrafts", legacyKey: SIDEBAR_TRASH_KEY, decode: parseTrashedDrafts },
  sectionState: { name: "sectionState", legacyKey: SIDEBAR_SECTIONS_KEY, decode: parseSectionState },
  sidebarVisibility: { name: "sidebarVisibility", legacyKey: SIDEBAR_VISIBILITY_KEY, decode: parseBoolean },
} as const satisfies { [Name in keyof SidebarStorageValues]: SidebarStorageKey<Name> }

function scopedStorageKey<Name extends keyof SidebarStorageValues>(key: SidebarStorageKey<Name>, scope: SidebarStorageScope): string {
  return `${key.legacyKey}:${SIDEBAR_STORAGE_VERSION}:${scope.kind}:${scope.id}`
}

function legacyScopedStorageKey<Name extends keyof SidebarStorageValues>(key: SidebarStorageKey<Name>, scope: SidebarStorageScope): string {
  return `${key.legacyKey}:${scope.id}`
}

function readDecoded<Name extends keyof SidebarStorageValues>(key: SidebarStorageKey<Name>, raw: string | null): SidebarStorageValues[Name] | null {
  if (raw === null) return null
  return key.decode(raw)
}

function writeMigratedValue<Name extends keyof SidebarStorageValues>(storage: StoragePort, key: SidebarStorageKey<Name>, target: string, raw: string): boolean {
  const value = readDecoded(key, raw)
  if (value === null) return true
  const serialized = JSON.stringify(value)
  try {
    storage.setItem(target, serialized)
    return storage.getItem(target) === serialized
  } catch {
    // StoragePort normally absorbs this; keep migration safe for injected ports too.
    return false
  }
}

/**
 * Migrate old sidebar values at the repository boundary. Anonymous unscoped
 * values are eligible once; account-scoped values from the prior format are
 * always eligible because the anonymous marker must not block a later account.
 */
function migrateLegacyValues(storage: StoragePort, scope: SidebarStorageScope): void {
  const marker = storage.getItem(SIDEBAR_STORAGE_MIGRATION_KEY)
  const migrateUnscoped = scope.kind === "anonymous" && marker !== SIDEBAR_STORAGE_VERSION
  let migrationComplete = true

  for (const name of STORAGE_KEY_NAMES) {
    const key = STORAGE_KEYS[name]
    const target = scopedStorageKey(key, scope)
    if (storage.getItem(target) !== null) continue

    const legacyScoped = storage.getItem(legacyScopedStorageKey(key, scope))
    if (legacyScoped !== null) {
      if (!writeMigratedValue(storage, key, target, legacyScoped)) migrationComplete = false
      continue
    }

    if (migrateUnscoped) {
      const legacyUnscoped = storage.getItem(key.legacyKey)
      if (legacyUnscoped !== null && !writeMigratedValue(storage, key, target, legacyUnscoped)) {
        migrationComplete = false
      }
    }
  }

  if (migrateUnscoped && migrationComplete) {
    try {
      storage.setItem(SIDEBAR_STORAGE_MIGRATION_KEY, SIDEBAR_STORAGE_VERSION)
    } catch {
      // Ignore unavailable storage; reads continue to use defaults.
    }
  }
}

export interface SidebarStorageRepository {
  readonly scope: SidebarStorageScope
  read<Key extends keyof SidebarStorageValues>(key: Key, fallback: SidebarStorageValues[Key]): SidebarStorageValues[Key]
  write<Key extends keyof SidebarStorageValues>(key: Key, value: SidebarStorageValues[Key]): void
  storageKey<Key extends keyof SidebarStorageValues>(key: Key): string
}

/** Versioned, typed repository for every sidebar preference and metadata value. */
export function createSidebarStorageRepository(
  scope = resolveSidebarStorageScope(),
  storage: StoragePort = createStoragePort(),
): SidebarStorageRepository {
  const safeStorage = createStoragePort(storage)
  migrateLegacyValues(safeStorage, scope)

  return {
    scope,
    read<Key extends keyof SidebarStorageValues>(key: Key, fallback: SidebarStorageValues[Key]): SidebarStorageValues[Key] {
      const descriptor = STORAGE_KEYS[key] as SidebarStorageKey<Key>
      return readDecoded(descriptor, safeStorage.getItem(scopedStorageKey(descriptor, scope))) ?? fallback
    },
    write<Key extends keyof SidebarStorageValues>(key: Key, value: SidebarStorageValues[Key]): void {
      const descriptor = STORAGE_KEYS[key] as SidebarStorageKey<Key>
      try {
        safeStorage.setItem(scopedStorageKey(descriptor, scope), JSON.stringify(value))
      } catch {
        // Ignore quota/private-browsing failures.
      }
    },
    storageKey<Key extends keyof SidebarStorageValues>(key: Key): string {
      return scopedStorageKey(STORAGE_KEYS[key] as SidebarStorageKey<Key>, scope)
    },
  }
}

function getRepository(): SidebarStorageRepository {
  return createSidebarStorageRepository()
}

type WidthStorageKey = "sidebarWidth" | "workspaceWidth" | "leftWorkspaceWidth"
type WidthSetting = { key: WidthStorageKey; fallback: number; min: number; max: number }

const WIDTH_SETTINGS = {
  sidebar: { key: "sidebarWidth", fallback: DEFAULT_SIDEBAR_WIDTH, min: MIN_SIDEBAR_WIDTH, max: MAX_SIDEBAR_WIDTH },
  workspace: { key: "workspaceWidth", fallback: DEFAULT_WORKSPACE_WIDTH, min: MIN_WORKSPACE_WIDTH, max: MAX_WORKSPACE_WIDTH },
  leftWorkspace: { key: "leftWorkspaceWidth", fallback: DEFAULT_LEFT_WORKSPACE_WIDTH, min: MIN_WORKSPACE_WIDTH, max: MAX_WORKSPACE_WIDTH },
} as const satisfies Record<string, WidthSetting>

function normalizeWidth(width: number, setting: WidthSetting): number {
  return Math.min(setting.max, Math.max(setting.min, Math.round(width)))
}

function readWidth(setting: WidthSetting): number {
  const stored = getRepository().read(setting.key, setting.fallback)
  return Number.isFinite(stored) && stored >= setting.min && stored <= setting.max ? stored : setting.fallback
}

function writeWidth(setting: WidthSetting, width: number): void {
  getRepository().write(setting.key, normalizeWidth(width, setting))
}

function useStoredWidth(setting: WidthSetting): readonly [number, (width: number) => void] {
  const [width, setWidthState] = useState<number>(() => readWidth(setting))

  useEffect(() => {
    const handleStorage = () => setWidthState(readWidth(setting))
    window.addEventListener("storage", handleStorage)
    return () => window.removeEventListener("storage", handleStorage)
  }, [setting])

  const setWidth = useCallback((newWidth: number) => {
    const normalized = normalizeWidth(newWidth, setting)
    writeWidth(setting, newWidth)
    setWidthState(normalized)
  }, [setting])

  return [width, setWidth] as const
}

export function useSidebarWidth() {
  return useStoredWidth(WIDTH_SETTINGS.sidebar)
}

export function useWorkspaceWidth() {
  return useStoredWidth(WIDTH_SETTINGS.workspace)
}

export function useLeftWorkspaceWidth() {
  return useStoredWidth(WIDTH_SETTINGS.leftWorkspace)
}

// ---------------- Width ----------------
export function getSidebarWidth(): number {
  return readWidth(WIDTH_SETTINGS.sidebar)
}

export function setSidebarWidth(width: number): void {
  writeWidth(WIDTH_SETTINGS.sidebar, width)
}

export function getWorkspaceWidth(): number {
  return readWidth(WIDTH_SETTINGS.workspace)
}

export function setWorkspaceWidth(width: number): void {
  writeWidth(WIDTH_SETTINGS.workspace, width)
}

export function getLeftWorkspaceWidth(): number {
  return readWidth(WIDTH_SETTINGS.leftWorkspace)
}

export function setLeftWorkspaceWidth(width: number): void {
  writeWidth(WIDTH_SETTINGS.leftWorkspace, width)
}

function updateStoredValue<Key extends keyof SidebarStorageValues>(
  key: Key,
  fallback: SidebarStorageValues[Key],
  update: (current: SidebarStorageValues[Key]) => SidebarStorageValues[Key],
): SidebarStorageValues[Key] {
  const repository = getRepository()
  const next = update(repository.read(key, fallback))
  repository.write(key, next)
  return next
}

// ---------------- Favorites ----------------
export function getPinnedDraftIds(): string[] {
  return getRepository().read("pinnedDraftIds", [])
}

export function isDraftPinned(id: string): boolean {
  return getPinnedDraftIds().includes(id)
}

export function setDraftPinned(id: string, pinned: boolean): void {
  updateStoredValue("pinnedDraftIds", [], (current) => {
    const ids = new Set(current)
    if (pinned) ids.add(id)
    else ids.delete(id)
    return Array.from(ids)
  })
}

export function toggleDraftPinned(id: string): boolean {
  let willPin = false
  updateStoredValue("pinnedDraftIds", [], (current) => {
    const ids = new Set(current)
    willPin = !ids.has(id)
    if (willPin) ids.add(id)
    else ids.delete(id)
    return Array.from(ids)
  })
  return willPin
}

// ---------------- Trash ----------------
export function getTrashedDrafts(): TrashedDraftMeta[] {
  return getRepository().read("trashedDrafts", [])
}

export function isDraftTrashed(id: string): boolean {
  return getTrashedDrafts().some((draft) => draft.id === id)
}

export function moveToTrash(draft: DraftMeta): void {
  setDraftPinned(draft.id, false)
  updateStoredValue("trashedDrafts", [], (drafts) => {
    const next = drafts.filter((entry) => entry.id !== draft.id)
    next.unshift({
      id: draft.id,
      title: draft.title || "Untitled",
      updatedAt: draft.updatedAt,
      nodeCount: draft.nodeCount,
      deletedAt: Date.now(),
    })
    return next
  })
}

export function restoreFromTrash(id: string): TrashedDraftMeta | null {
  let target: TrashedDraftMeta | null = null
  updateStoredValue("trashedDrafts", [], (drafts) => {
    target = drafts.find((entry) => entry.id === id) ?? null
    return target ? drafts.filter((entry) => entry.id !== id) : drafts
  })
  return target
}

export function removeFromTrash(id: string): void {
  updateStoredValue("trashedDrafts", [], (drafts) => drafts.filter((entry) => entry.id !== id))
}

export function emptyTrash(): string[] {
  let removedIds: string[] = []
  updateStoredValue("trashedDrafts", [], (drafts) => {
    removedIds = drafts.map((entry) => entry.id)
    return []
  })
  return removedIds
}

// ---------------- Section Accordions ----------------
export function getSectionState(sectionKey: string, defaultOpen = true): boolean {
  return getRepository().read("sectionState", {})[sectionKey] ?? defaultOpen
}

export function setSectionState(sectionKey: string, open: boolean): void {
  updateStoredValue("sectionState", {}, (state) => ({ ...state, [sectionKey]: open }))
}

export function getSidebarVisibility(defaultVisible = true): boolean {
  return getRepository().read("sidebarVisibility", defaultVisible)
}

export function setSidebarVisibility(visible: boolean): void {
  getRepository().write("sidebarVisibility", visible)
}
