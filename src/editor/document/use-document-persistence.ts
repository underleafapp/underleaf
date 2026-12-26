import { useCallback, useEffect, useRef } from "react"

import { markPerformance } from "@/lib/performance"
import { useDocumentStore } from "./store"

export interface UseDocumentAutosaveResult {
  onValueChange: () => void
  saveNow: () => Promise<void>
}

/** How long a save request waits for the room to acknowledge pending edits. */
const ROOM_SAVE_WAIT_MS = 200

function hasUnsavedEdits(): boolean {
  const state = useDocumentStore.getState()
  // A connected file room saves every edit a moment later, and on `pagehide`, unless saving is failing.
  if (state.liveMode === "live" && state.live.message !== "disconnected" && state.saveError === null) return false
  return state.globalRevision !== state.savedRevision
}

/**
 * Edit tracking for the open editor. The file's room owns persistence
 * (`use-desktop-room.ts`). This hook only marks the document dirty and warns
 * before closing a page whose edits have nowhere to go.
 */
export function useDocumentPersistence(): UseDocumentAutosaveResult {
  const boundDocumentIdRef = useRef(useDocumentStore.getState().id)
  const firstInputReportedRef = useRef(false)

  const onValueChange = useCallback(() => {
    const state = useDocumentStore.getState()
    if (state.id !== boundDocumentIdRef.current) return
    if (!firstInputReportedRef.current) {
      firstInputReportedRef.current = true
      markPerformance("underleaf.first-input")
    }
    state.touchContent()
  }, [])

  const saveNow = useCallback(async () => {
    await new Promise((resolve) => setTimeout(resolve, ROOM_SAVE_WAIT_MS))
  }, [])

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!hasUnsavedEdits()) return
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", handleBeforeUnload)
    return () => window.removeEventListener("beforeunload", handleBeforeUnload)
  }, [])

  return { onValueChange, saveNow }
}
