import { useCallback, useEffect, useRef, type MutableRefObject } from "react"
import type { Value } from "platejs"
import type { PlateEditor } from "platejs/react"

import { resetDocumentStore, useDocumentStore } from "@/editor/document/store"
import type { UnderleafDocument } from "@/editor/document/schema"
import { logger } from "@/lib/client-logger"
import { loadBrowserDocument, saveBrowserDocument } from "./browser-document-storage"

/** How long typing pauses before the draft is written. */
const SAVE_DELAY_MS = 500

/** Hydrate the editor from the draft kept in this browser. */
export function useBrowserDocumentLoader(enabled: boolean, initialContentRef: MutableRefObject<Value | null>): void {
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    resetDocumentStore()
    void loadBrowserDocument()
      .then((document) => {
        if (cancelled) return
        initialContentRef.current = document.content as unknown as Value
        const store = useDocumentStore.getState()
        store.setDocumentIdentity(document.id, document.createdAt)
        useDocumentStore.setState({ title: document.title, publishing: document.publishing, variables: document.variables })
        store.markSaved()
        store.setIsLoaded(true)
      })
      .catch((error: unknown) => {
        if (cancelled) return
        logger.warn(`[browser] draft could not be opened: ${error instanceof Error ? error.message : String(error)}`)
        const store = useDocumentStore.getState()
        store.setErrorReason("storage-unavailable")
        store.setIsLoaded(true)
      })
    return () => { cancelled = true }
  }, [enabled, initialContentRef])
}

/**
 * Write the open document to browser storage shortly after each change
 * (content or metadata). Returns a flush for Cmd+S.
 */
export function useBrowserAutosave(editor: PlateEditor, enabled: boolean): () => Promise<void> {
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const save = useCallback(async () => {
    clearTimeout(timerRef.current)
    timerRef.current = undefined
    const state = useDocumentStore.getState()
    if (!state.id || state.globalRevision === state.savedRevision) return
    const revision = state.globalRevision
    const document: UnderleafDocument = {
      version: 2,
      schemaRevision: 2,
      id: state.id,
      title: state.title,
      content: editor.children as unknown as UnderleafDocument["content"],
      variables: state.variables,
      publishing: state.publishing,
      createdAt: state.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    state.setSaveStatus("saving")
    try {
      await saveBrowserDocument(document)
      useDocumentStore.getState().markSaved(revision)
    } catch (error) {
      logger.warn(`[browser] draft could not be saved: ${error instanceof Error ? error.message : String(error)}`)
      useDocumentStore.getState().setSaveStatus("error")
    }
  }, [editor])

  useEffect(() => {
    if (!enabled) return
    const unsubscribe = useDocumentStore.subscribe((state, previous) => {
      if (state.globalRevision === previous.globalRevision) return
      clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => { void save() }, SAVE_DELAY_MS)
    })
    // Leaving the page writes whatever is still waiting.
    const flush = () => { if (timerRef.current !== undefined) void save() }
    const onHidden = () => { if (document.visibilityState === "hidden") flush() }
    window.addEventListener("pagehide", flush)
    document.addEventListener("visibilitychange", onHidden)
    return () => {
      unsubscribe()
      window.removeEventListener("pagehide", flush)
      document.removeEventListener("visibilitychange", onHidden)
      flush()
    }
  }, [enabled, save])

  return save
}
