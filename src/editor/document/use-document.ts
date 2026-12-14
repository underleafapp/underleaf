import { useRef } from "react"
import type { Value } from "platejs"

import { useDocumentStore } from "./store"
import { useLiveSessionLoader } from "@/features/live/use-live-session-loader"
import { useBrowserDocumentLoader } from "@/features/browser-editor/use-browser-document"
import {
  useDocumentPersistence,
  type UseDocumentAutosaveResult,
} from "./use-document-persistence"

export interface UseDocumentResult {
  isLoaded: boolean
  errorReason: string | null
  /** Stable initial value for the editor (only meaningful once loaded). */
  initialContent: Value | null
  id: string
}

/**
 * Where the open document lives: a local file's editor session (the app), or
 * the one draft kept in this browser (the website, without the app).
 */
export type DocumentSource = { kind: "live"; sessionId: string } | { kind: "browser" }

/**
 * Loads the document and says whether it opened. Plate owns the document
 * value; the loader writes the stable initial value into a ref. A file's
 * room saves every change; a browser draft is saved by `useBrowserAutosave`.
 * Only what the editor page needs is read here: the page re-renders when any
 * of it changes, so the title, settings and save state are read where shown.
 */
export function useDocument(source: DocumentSource): UseDocumentResult {
  const initialContentRef = useRef<Value | null>(null)
  useLiveSessionLoader(source.kind === "live" ? source.sessionId : undefined, initialContentRef)
  useBrowserDocumentLoader(source.kind === "browser", initialContentRef)

  return {
    isLoaded: useDocumentStore((state) => state.isLoaded),
    errorReason: useDocumentStore((state) => state.errorReason),
    initialContent: initialContentRef.current,
    id: useDocumentStore((state) => state.id),
  }
}

/** Track edits on the open editor; the file's room saves them. */
export function useDocumentAutosave(): UseDocumentAutosaveResult {
  return useDocumentPersistence()
}

export type { UseDocumentAutosaveResult }
