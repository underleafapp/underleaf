import { useCallback, useEffect, useRef, type MutableRefObject } from "react"
import type { Value } from "platejs"
import type { PlateEditor } from "platejs/react"

import { resetDocumentStore, useDocumentStore } from "@/editor/document/store"
import { toDocumentContent } from "@/editor/document/document-persistence-utils"
import { CURRENT_DOCUMENT_SCHEMA_REVISION, CURRENT_DOCUMENT_VERSION, type UnderleafDocument } from "@underleaf/document-core/schema"
import { logger } from "@/lib/client-logger"
import { applyOutsideDocument } from "@/features/desktop-editor/apply-outside"
import { browserDocumentStamp, loadBrowserDocument, saveBrowserDocument } from "./browser-document-storage"
import { mergeDrafts, sameDraft, type DraftState } from "./merge-drafts"

/** How long typing pauses before the draft is written. */
const SAVE_DELAY_MS = 500
/** Tells the other tabs that have the draft open that it was written. */
const CHANNEL = "underleaf-draft"

/** The draft as this tab last read or wrote it: what its own changes are measured from. */
let known: { state: DraftState; stamp: string | undefined; id: string; createdAt: string } | null = null

/** Hydrate the editor from the draft kept in this browser. */
export function useBrowserDocumentLoader(enabled: boolean, initialContentRef: MutableRefObject<Value | null>): void {
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    resetDocumentStore()
    void loadBrowserDocument()
      .then(({ document, stamp }) => {
        if (cancelled) return
        known = { state: document, stamp, id: document.id, createdAt: document.createdAt }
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
 *
 * The draft can be open in several tabs: each takes in what another one writes, and a tab whose copy is out of date
 * merges (merge-drafts.ts) instead of writing over it.
 */
export function useBrowserAutosave(editor: PlateEditor, enabled: boolean): () => Promise<void> {
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const channelRef = useRef<BroadcastChannel | null>(null)

  /** This tab's draft as it is on the page now. */
  const current = useCallback((): DraftState => {
    const { title, publishing, variables } = useDocumentStore.getState()
    return { title, publishing, variables, content: toDocumentContent(editor.children) as unknown as DraftState["content"] }
  }, [editor])

  /** Takes in what another tab wrote, keeping what this one has not saved yet. */
  const takeIn = useCallback(async () => {
    if (!known || await browserDocumentStamp() === known.stamp) return
    const { document, stamp } = await loadBrowserDocument()
    if (stamp === undefined || !known || stamp === known.stamp) return
    const mine = current()
    const merged = mergeDrafts(known.state, mine, document)
    known = { state: document, stamp, id: document.id, createdAt: document.createdAt }
    if (!sameDraft(merged, mine)) applyOutsideDocument(editor, { ...document, ...merged })
  }, [editor, current])

  const save = useCallback(async () => {
    clearTimeout(timerRef.current)
    timerRef.current = undefined
    const store = useDocumentStore.getState()
    if (!known || !store.id || store.globalRevision === store.savedRevision) return
    store.setSaveStatus("saving")
    try {
      // Another tab may write between taking its draft in and writing: look again, a few times at most.
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const revision = useDocumentStore.getState().globalRevision
        const state = current()
        // What came from the other tab is already stored: writing it back would send the two round in circles.
        const unchanged = sameDraft(state, known.state)
        const document: UnderleafDocument = { version: CURRENT_DOCUMENT_VERSION, schemaRevision: CURRENT_DOCUMENT_SCHEMA_REVISION, ...state, id: known.id, createdAt: known.createdAt, updatedAt: new Date().toISOString() }
        const stamp = unchanged ? known.stamp : await saveBrowserDocument(document, known.stamp)
        if (stamp !== null) {
          known = { ...known, state, stamp }
          useDocumentStore.getState().markSaved(revision)
          if (!unchanged) channelRef.current?.postMessage(stamp)
          return
        }
        await takeIn()
      }
      throw new Error("another tab keeps writing")
    } catch (error) {
      logger.warn(`[browser] draft could not be saved: ${error instanceof Error ? error.message : String(error)}`)
      useDocumentStore.getState().setSaveError(error instanceof Error ? error.message : "")
    }
  }, [current, takeIn])

  useEffect(() => {
    if (!enabled) return
    const unsubscribe = useDocumentStore.subscribe((state, previous) => {
      if (state.globalRevision === previous.globalRevision) return
      clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => { void save() }, SAVE_DELAY_MS)
    })
    const look = () => { takeIn().catch(() => { /* Storage is away: the next save says so. */ }) }
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(CHANNEL)
    channelRef.current = channel
    if (channel) channel.onmessage = look
    // Leaving the page writes whatever is still waiting.
    const flush = () => { if (timerRef.current !== undefined) void save() }
    // A tab the browser had put to sleep hears no messages: it looks when it is shown again.
    const onVisibility = () => { if (document.visibilityState === "hidden") flush(); else look() }
    window.addEventListener("pagehide", flush)
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      unsubscribe()
      window.removeEventListener("pagehide", flush)
      document.removeEventListener("visibilitychange", onVisibility)
      flush()
      channelRef.current = null
      channel?.close()
    }
  }, [enabled, save, takeIn])

  return save
}
