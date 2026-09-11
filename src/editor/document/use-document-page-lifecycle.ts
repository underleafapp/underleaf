import { useEffect, useRef } from "react"
import { createPageLifecyclePort } from "@/lib/browser-ports"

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

    const handleBeforeUnload = (event: Event) => {
      const current = optionsRef.current
      if (!current.hasPendingChanges()) return
      const keepalive = current.canUseKeepalive()
      // Keep the browser's prompt fallback for oversized payloads and an
      // already-running non-keepalive save, which cannot be made reliable
      // after navigation starts.
      if (!keepalive || current.isSaveInFlight()) {
        const beforeUnloadEvent = event as BeforeUnloadEvent
        beforeUnloadEvent.preventDefault()
        beforeUnloadEvent.returnValue = ""
      }
      current.cancelScheduledSave()
      void current.flush({ keepalive, flush: true })
    }

    const handleOnline = () => optionsRef.current.onOnline?.()

    const lifecycle = createPageLifecyclePort()
    const unsubscribeVisibility = lifecycle.subscribe("visibilitychange", handleVisibility)
    const unsubscribeBeforeUnload = lifecycle.subscribe("beforeunload", handleBeforeUnload)
    const unsubscribePagehide = lifecycle.subscribe("pagehide", runFlush)
    const unsubscribeOnline = lifecycle.subscribe("online", handleOnline)

    return () => {
      // A component unmount is a document lifecycle boundary too. Use the
      // same bounded keepalive decision as pagehide, then remove listeners.
      runFlush()
      unsubscribeVisibility()
      unsubscribeBeforeUnload()
      unsubscribePagehide()
      unsubscribeOnline()
    }
  }, [])
}
