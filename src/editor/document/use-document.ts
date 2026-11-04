import { useRef } from "react"
import type { Value } from "platejs"
import type { PlateEditor } from "platejs/react"

import { useDocumentStore, type DocumentActions, type DocumentState } from "./store"
import { useDocumentLoader } from "./use-document-loader"
import { useLiveSessionLoader } from "@/features/live/use-live-session-loader"
import { useDocumentPageLifecycle } from "./use-document-page-lifecycle"
import {
  useDocumentPersistence,
  type UseDocumentAutosaveResult,
} from "./use-document-persistence"

export interface UseDocumentOptions {
  selectedDraftId?: string
  templateId?: string
  isNew?: boolean
  onDraftIdChange?: (draftId: string) => void
  /** Open a local file through its live session room. */
  liveSessionId?: string
}

export interface UseDocumentResult {
  isLoaded: boolean
  errorReason: string | null
  /** Stable initial value for the editor (only meaningful once loaded). */
  initialContent: Value | null
  id: string
  title: string
  publishing: DocumentState["publishing"]
  variables: DocumentState["variables"]
  saveStatus: DocumentState["saveStatus"]
  setTitle: (title: string) => void
  setPublishing: DocumentActions["setPublishing"]
  setVariables: DocumentActions["setVariables"]
}

/**
 * Loads (or creates) a V2 document and exposes its metadata. Plate owns the
 * document value; the loader writes the stable initial value into a ref and
 * the editor's persistence owner later captures live children for saves.
 */
export function useDocument(options: UseDocumentOptions = {}): UseDocumentResult {
  const initialContentRef = useRef<Value | null>(null)
  useDocumentLoader({
    requestedId: options.selectedDraftId,
    templateId: options.templateId,
    creationRequested: options.isNew === true,
    onDraftIdChange: options.onDraftIdChange,
    initialContentRef,
    disabled: options.liveSessionId !== undefined,
  })
  useLiveSessionLoader(options.liveSessionId, initialContentRef)

  return {
    isLoaded: useDocumentStore((state) => state.isLoaded),
    errorReason: useDocumentStore((state) => state.errorReason),
    initialContent: initialContentRef.current,
    id: useDocumentStore((state) => state.id),
    title: useDocumentStore((state) => state.title),
    publishing: useDocumentStore((state) => state.publishing),
    variables: useDocumentStore((state) => state.variables),
    saveStatus: useDocumentStore((state) => state.saveStatus),
    setTitle: useDocumentStore.getState().setTitle,
    setPublishing: useDocumentStore.getState().setPublishing,
    setVariables: useDocumentStore.getState().setVariables,
  }
}

/** Attach persistence and page lifecycle flushing to a live Plate editor. */
export function useDocumentAutosave(editor: PlateEditor): UseDocumentAutosaveResult {
  const persistence = useDocumentPersistence(editor)
  useDocumentPageLifecycle(persistence.pageLifecycle)
  return {
    onValueChange: persistence.onValueChange,
    saveNow: persistence.saveNow,
    saveBarrier: persistence.saveBarrier,
    discardPendingChanges: persistence.discardPendingChanges,
  }
}

export type { UseDocumentAutosaveResult }
