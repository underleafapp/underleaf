import { useLocalStorage } from "usehooks-ts"
import type { BlockType } from "@/types/block"

const STORAGE_KEY = "underleaf-block-defaults:v1"

export type BlockDefaultsMap = Partial<Record<BlockType, Record<string, unknown>>>

function normalizeBlockDefaults(value: unknown): BlockDefaultsMap {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {}

  const normalized: Record<string, Record<string, unknown>> = {}
  for (const [type, defaults] of Object.entries(value)) {
    if (typeof defaults !== "object" || defaults === null || Array.isArray(defaults)) continue
    normalized[type] = defaults as Record<string, unknown>
  }
  return normalized as BlockDefaultsMap
}

function deserializeBlockDefaults(raw: string): BlockDefaultsMap {
  try {
    return normalizeBlockDefaults(JSON.parse(raw) as unknown)
  } catch {
    return {}
  }
}

export function loadBlockDefaults(): BlockDefaultsMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    return deserializeBlockDefaults(raw)
  } catch {
    return {}
  }
}

export function saveBlockDefaults(map: BlockDefaultsMap): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {
  }
}

export function clearAllBlockDefaults(): void {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
  }
}

export function useUserDefaults() {
  const [blockDefaults, setBlockDefaults] = useLocalStorage<BlockDefaultsMap>(STORAGE_KEY, {}, {
    deserializer: deserializeBlockDefaults,
  })

  const saveBlockDefault = (type: BlockType, data: Record<string, unknown>) => {
    setBlockDefaults((prev) => ({ ...prev, [type]: { ...prev[type], ...data } }))
  }

  const clearBlockDefault = (type: BlockType) => {
    setBlockDefaults((prev) => {
      const next = { ...prev }
      delete next[type]
      return next
    })
  }

  const mergeDefaults = (type: BlockType, defaultData: Record<string, unknown>): Record<string, unknown> => {
    const defaults = blockDefaults[type]
    if (!defaults) return defaultData
    return { ...defaultData, ...defaults }
  }

  return { blockDefaults, saveBlockDefault, clearBlockDefault, mergeDefaults }
}
