import { useEffect, type MutableRefObject } from "react"
import type { Value } from "platejs"
import { apiRequest } from "@/lib/api-client"
import { resetDocumentStore, useDocumentStore } from "@/editor/document/store"
import type { UnderleafDocument } from "@/editor/document/schema"
import { logger } from "@/lib/client-logger"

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
    void apiRequest<{ document: UnderleafDocument; version: number }>(`/api/live/sessions/${encodeURIComponent(sessionId)}`, { signal: controller.signal })
      .then(({ document, version }) => {
        if (controller.signal.aborted) return
        initialContentRef.current = document.content as unknown as Value
        const store = useDocumentStore.getState()
        store.setDocumentIdentity(document.id, document.createdAt)
        useDocumentStore.setState({ title: document.title, publishing: document.publishing, variables: document.variables, cloudVersion: version })
        store.markSaved()
        store.setIsLoaded(true)
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        logger.warn(`[live] session could not be opened: ${error instanceof Error ? error.message : String(error)}`)
        const store = useDocumentStore.getState()
        store.setErrorReason("not-found")
        store.setIsLoaded(true)
      })
    return () => controller.abort()
  }, [initialContentRef, sessionId])
}
