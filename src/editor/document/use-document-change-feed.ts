import { useEffect, useRef } from "react"
import { z } from "zod"
import type { ChangeFeedEntry } from "@underleaf/contracts/agent/change-feed"
import type { PlateEditor } from "platejs/react"
import { changeFeed } from "@/features/change-feed/client"
import { ApiError, apiRequestParsed } from "@/lib/api-client"
import { useAuthStore } from "@/lib/auth-store"
import { waitForDraftRetry } from "@/lib/draft-api-client"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "./schema"
import { useDocumentStore } from "./store"
import { RemoteRefreshController } from "./remote-refresh"
import { reloadRemoteDocument } from "./reload-remote-document"
import { createDocumentConflict } from "./document-conflict"

const remoteSchema = UNDERLEAF_DOCUMENT_SCHEMA.and(z.object({ _version: z.number().int().positive(), trashed: z.boolean().optional() }))
export interface DocumentChangeFeedOptions {
  currentDocument(): ReturnType<typeof UNDERLEAF_DOCUMENT_SCHEMA.parse> | null
  isSaveInFlight(): boolean
}

/** One feed belongs to one account/document. A switch cancels every pending read. */
export function useDocumentChangeFeed(editor: PlateEditor, options: DocumentChangeFeedOptions): void {
  const accountId = useAuthStore(state => state.user?.id)
  const documentId = useDocumentStore(state => state.id)
  const loaded = useDocumentStore(state => state.isLoaded)
  // A connected room streams changes itself.
  const live = useDocumentStore(state => state.liveMode === "live")
  const optionsRef = useRef(options)
  optionsRef.current = options
  useEffect(() => {
    if (!accountId || !documentId || !loaded || live) return
    const abort = new AbortController()
    let composing = false
    let latestChange: ChangeFeedEntry | undefined
    const refresh = new RemoteRefreshController(documentId, {
      state: () => {
        const state = useDocumentStore.getState()
        return { documentId: state.id, version: state.cloudVersion ?? 0, revision: state.globalRevision, savedRevision: state.savedRevision, saving: optionsRef.current.isSaveInFlight(), composing, locked: state.isMutationLocked }
      },
      load: async (id, minimumVersion, signal) => {
        // Match repository visibility retries before treating a missing read
        // as authoritative. A committed change can precede replica visibility.
        for (let attempt = 0; ; attempt += 1) {
          if (attempt > 0) await waitForDraftRetry(500 * attempt, signal)
          try {
            const value = await apiRequestParsed<z.infer<typeof remoteSchema>>(`/api/drafts/${encodeURIComponent(id)}?minimumVersion=${minimumVersion}`, remoteSchema, { signal, timeoutMs: 10_000 })
            return { document: value, version: value._version, trashed: value.trashed }
          } catch (error) {
            if (!(error instanceof ApiError) || error.status !== 404) throw error
            if (attempt >= 2) return null
          }
        }
      },
      apply: (document, version) => {
        reloadRemoteDocument(editor, document, version, { preserveSelection: true })
        if (latestChange?.serverVersion === version && latestChange.actor.type === "agent") {
          useDocumentStore.getState().setExternalChange({ actor: latestChange.actor.name ?? "an agent", version, operationId: latestChange.operationId })
        }
      },
      conflict: (remote, version) => {
        const local = optionsRef.current.currentDocument()
        if (!local) return
        const state = useDocumentStore.getState()
        state.setDocumentConflict(createDocumentConflict({ local, localRevision: state.globalRevision, expectedVersion: state.cloudVersion, remote, remoteVersion: version, source: "agent", message: "This document was updated elsewhere. Your unsaved changes have been preserved." }))
        state.setSaveStatus("conflict")
      },
      unavailable: (id, reason) => {
        if (useDocumentStore.getState().id === id) {
          useDocumentStore.getState().setRemoteAvailability(reason)
          useDocumentStore.getState().setSaveStatus("conflict")
        }
      },
      restored: id => {
        const state = useDocumentStore.getState()
        if (state.id !== id) return
        state.setRemoteAvailability("available")
        state.setSaveStatus(state.documentConflict ? "conflict" : state.globalRevision === state.savedRevision ? "saved" : "idle")
      },
    })
    // The shared feed can advance between document load and subscription. A
    // first reconciliation closes that gap even if its next page is empty.
    refresh.invalidate()
    const unsubscribe = changeFeed.subscribe(accountId, async page => {
      if (abort.signal.aborted || useAuthStore.getState().user?.id !== accountId) return
      for (const event of page.changes) {
        if (event.documentId !== documentId) continue
        if (event.type === "document.deleted") refresh.markUnavailable("deleted")
        else if (event.type === "document.metadata_updated" && event.metadata?.trashed === true) refresh.markUnavailable("trashed")
        else {
          if (event.type === "document.metadata_updated" && event.metadata?.trashed === false) {
            refresh.markRestored()
          }
          if (event.serverVersion !== undefined) {
            refresh.request(event.serverVersion)
            if ((latestChange?.serverVersion ?? 0) <= event.serverVersion) latestChange = event
          }
        }
        if (event.type.startsWith("history.")) useDocumentStore.getState().bumpSnapshotRevision()
      }
      if (page.resetRequired) refresh.invalidate()
      await refresh.flush(abort.signal)
    })
    const resume = () => changeFeed.resume()
    const compositionStart = () => { composing = true }
    const compositionEnd = () => { composing = false; resume() }
    document.addEventListener("compositionstart", compositionStart, true)
    document.addEventListener("compositionend", compositionEnd, true)
    return () => {
      abort.abort()
      unsubscribe()
      document.removeEventListener("compositionstart", compositionStart, true)
      document.removeEventListener("compositionend", compositionEnd, true)
    }
  }, [accountId, documentId, loaded, live, editor])
}
