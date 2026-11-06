import { useEffect, useMemo, useState } from "react"
import type { DraftViewMode } from "@/components/draft-card"
import { normalizeDraftSearchState, type DraftSortOption } from "@/features/documents/selectors"
import { createStoragePort, type StoragePort } from "@/lib/browser-ports"
import { captureSentryException } from "@/lib/sentry"
import { logger } from "@/lib/client-logger"

function readSort(storage: StoragePort): DraftSortOption {
  try {
    const stored = storage.getItem("underleaf:document-sort")
    const sortBy = normalizeDraftSearchState({ sortBy: stored }).sortBy
    // Home no longer offers sorting by block count; fall back to last edited.
    return sortBy.startsWith("nodes-") ? "updated-desc" : sortBy
  } catch {
    return "updated-desc"
  }
}

function readView(storage: StoragePort): DraftViewMode {
  try {
    return storage.getItem("underleaf:document-view") === "list" ? "list" : "grid"
  } catch {
    return "grid"
  }
}

function persist(storage: StoragePort, key: string, value: string, context: string): void {
  try {
    storage.setItem(key, value)
  } catch (error) {
    logger.warn("[home] localStorage write failed", { error: error instanceof Error ? error.message : String(error) })
    captureSentryException(error instanceof Error ? error : new Error(String(error)), { context })
  }
}

export function useHomeDisplaySettings(storage?: StoragePort) {
  const storagePort = useMemo(() => storage ?? createStoragePort(), [storage])
  const [sortBy, setSortBy] = useState<DraftSortOption>(() => readSort(storagePort))
  const [documentView, setDocumentView] = useState<DraftViewMode>(() => readView(storagePort))

  useEffect(() => {
    persist(storagePort, "underleaf:document-sort", sortBy, "localStorage_write_sort")
  }, [sortBy, storagePort])

  useEffect(() => {
    persist(storagePort, "underleaf:document-view", documentView, "localStorage_write_view")
  }, [documentView, storagePort])

  return { sortBy, setSortBy, documentView, setDocumentView }
}
