import { useEffect, type MutableRefObject } from "react"
import type { Value } from "platejs"
import { apiRequest } from "@/lib/api-client"
import { resetDocumentStore, useDocumentStore } from "@/editor/document/store"
import type { UnderleafDocument } from "@/editor/document/schema"
import { logger } from "@/lib/client-logger"
import { desktopApp } from "@/lib/desktop-app"
import { baseDigests, desktopPaths, desktopSessionPath, isDesktopSession } from "@/features/desktop-editor/desktop-session"

/**
 * Hydrate the editor from a local-file session room. The file on disk stays
 * the stored copy; this editor only ever saves through the room.
 */
export function useLiveSessionLoader(sessionId: string | undefined, initialContentRef: MutableRefObject<Value | null>): void {
  useEffect(() => {
    if (!sessionId) return
    const controller = new AbortController()
    resetDocumentStore()
    useDocumentStore.getState().setLive({ sessionId })
    const desktop = isDesktopSession(sessionId) ? desktopApp()?.editor : undefined
    const opened = desktop
      ? desktop.open(desktopSessionPath(sessionId)).then(({ document, fileDigest }) => {
        baseDigests.set(sessionId, fileDigest)
        return { document: document as unknown as UnderleafDocument, version: 0 }
      })
      : apiRequest<{ document: UnderleafDocument; version: number }>(`/api/live/sessions/${encodeURIComponent(sessionId)}`, { signal: controller.signal })
    void opened
      .then(({ document, version }) => {
        if (controller.signal.aborted) return
        initialContentRef.current = document.content as unknown as Value
        const store = useDocumentStore.getState()
        store.setDocumentIdentity(document.id, document.createdAt)
        if (desktop) desktopPaths.set(document.id, desktopSessionPath(sessionId))
        useDocumentStore.setState({ title: document.title, publishing: document.publishing, variables: document.variables, cloudVersion: version })
        store.markSaved()
        store.setIsLoaded(true)
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        logger.warn(`[live] session could not be opened: ${error instanceof Error ? error.message : String(error)}`)
        const store = useDocumentStore.getState()
        useDocumentStore.setState({ errorDetail: openErrorText(error) })
        store.setErrorReason("not-found")
        store.setIsLoaded(true)
      })
    return () => controller.abort()
  }, [initialContentRef, sessionId])
}

/** The engine's reason, as one sentence for the page. */
function openErrorText(error: unknown): string | undefined {
  const raw = error instanceof Error ? error.message : typeof error === "object" && error !== null && "message" in error ? String((error as { message: unknown }).message) : typeof error === "string" ? error : undefined
  const text = raw?.trim().replace(/^Error:\s*/, "")
  return text ? text.slice(0, 500) : undefined
}
