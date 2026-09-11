import { useEffect, useState } from "react"
import type { DraftViewMode } from "@/components/draft-card"
import type { DraftSortOption } from "@/features/documents/selectors"
import { captureSentryException } from "@/lib/sentry"
import { logger } from "@/lib/client-logger"

const SORT_OPTIONS: readonly DraftSortOption[] = [
  "updated-desc",
  "updated-asc",
  "title-asc",
  "title-desc",
  "nodes-desc",
  "nodes-asc",
]

function readSort(): DraftSortOption {
  if (typeof localStorage === "undefined") return "updated-desc"
  try {
    const stored = localStorage.getItem("underleaf:document-sort")
    return SORT_OPTIONS.includes(stored as DraftSortOption) ? stored as DraftSortOption : "updated-desc"
  } catch {
    return "updated-desc"
  }
}

function readView(): DraftViewMode {
  if (typeof localStorage === "undefined") return "grid"
  try {
    return localStorage.getItem("underleaf:document-view") === "list" ? "list" : "grid"
  } catch {
    return "grid"
  }
}

function persist(key: string, value: string, context: string): void {
  try {
    localStorage.setItem(key, value)
  } catch (error) {
    logger.warn("[home] localStorage write failed", { error: error instanceof Error ? error.message : String(error) })
    captureSentryException(error instanceof Error ? error : new Error(String(error)), { context })
  }
}

export function useHomeDisplaySettings() {
  const [sortBy, setSortBy] = useState<DraftSortOption>(readSort)
  const [documentView, setDocumentView] = useState<DraftViewMode>(readView)

  useEffect(() => {
    persist("underleaf:document-sort", sortBy, "localStorage_write_sort")
  }, [sortBy])

  useEffect(() => {
    persist("underleaf:document-view", documentView, "localStorage_write_view")
  }, [documentView])

  return { sortBy, setSortBy, documentView, setDocumentView }
}
