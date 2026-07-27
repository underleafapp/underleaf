import { useState, useEffect } from "react"
import type { BlockType } from "@/types/block"

const STORAGE_KEY = "underleaf-block-defaults:v1"

export type BlockDefaultsMap = Partial<Record<BlockType, Record<string, unknown>>>

export function loadBlockDefaults(): BlockDefaultsMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    return JSON.parse(raw) as BlockDefaultsMap
  } catch {
    return {}
  }
}

export function saveBlockDefaults(map: BlockDefaultsMap): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {
    // localStorage full or unavailable — silently fail
  }
}

export function clearAllBlockDefaults(): void {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // silently fail
  }
}

export function useUserDefaults() {
  const [blockDefaults, setBlockDefaults] = useState<BlockDefaultsMap>(loadBlockDefaults)

  useEffect(() => {
    saveBlockDefaults(blockDefaults)
  }, [blockDefaults])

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
