import { useEffect, useRef } from "react"

export interface DocumentPageLifecycleOptions {
  hasPendingChanges: () => boolean
  canUseKeepalive: () => boolean
  cancelScheduledSave: () => void
  flush: (options?: { keepalive?: boolean; flush?: boolean }) => Promise<void>
  isSaveInFlight: () => boolean
  onOnline?: () => void
}

/**
 * Bridges browser lifecycle events to the persistence owner. Callbacks live
 * in refs so listener registration is stable while the active editor and
 * document change during React renders.
 */
export function useDocumentPageLifecycle(options: DocumentPageLifecycleOptions): void {
  const optionsRef = useRef(options)
  optionsRef.current = options

  useEffect(() => {
    const runFlush = () => {
      const current = optionsRef.current
      if (!current.hasPendingChanges()) return
      const keepalive = current.canUseKeepalive()
      current.cancelScheduledSave()
      void current.flush({ keepalive, flush: true })
    }

    const handleVisibility = () => {
      if (document.hidden) runFlush()
    }

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      const current = optionsRef.current
      if (!current.hasPendingChanges()) return
      const keepalive = current.canUseKeepalive()
      // Keep the browser's prompt fallback for oversized payloads and an
      // already-running non-keepalive save, which cannot be made reliable
      // after navigation starts.
      if (!keepalive || current.isSaveInFlight()) {
        event.preventDefault()
        event.returnValue = ""
      }
      current.cancelScheduledSave()
      void current.flush({ keepalive, flush: true })
    }

    const handleOnline = () => optionsRef.current.onOnline?.()

    document.addEventListener("visibilitychange", handleVisibility)
    window.addEventListener("beforeunload", handleBeforeUnload)
    window.addEventListener("pagehide", runFlush)
    window.addEventListener("online", handleOnline)

    return () => {
      // A component unmount is a document lifecycle boundary too. Use the
      // same bounded keepalive decision as pagehide, then remove listeners.
      runFlush()
      document.removeEventListener("visibilitychange", handleVisibility)
      window.removeEventListener("beforeunload", handleBeforeUnload)
      window.removeEventListener("pagehide", runFlush)
      window.removeEventListener("online", handleOnline)
    }
  }, [])
}
