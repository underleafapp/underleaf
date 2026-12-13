import { useRef } from "react"
import type { Value } from "platejs"

import { useDocumentStore, type DocumentActions, type DocumentState } from "./store"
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
  title: string
  publishing: DocumentState["publishing"]
  variables: DocumentState["variables"]
  saveStatus: DocumentState["saveStatus"]
  setTitle: (title: string) => void
  setPublishing: DocumentActions["setPublishing"]
  setVariables: DocumentActions["setVariables"]
}

/**
 * Where the open document lives: a local file's editor session (the app), or
 * the one draft kept in this browser (the website, without the app).
 */
export type DocumentSource = { kind: "live"; sessionId: string } | { kind: "browser" }

/**
 * Loads the document and exposes its metadata. Plate owns the document
 * value; the loader writes the stable initial value into a ref. A file's
 * room saves every change; a browser draft is saved by `useBrowserAutosave`.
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
    title: useDocumentStore((state) => state.title),
    publishing: useDocumentStore((state) => state.publishing),
    variables: useDocumentStore((state) => state.variables),
    saveStatus: useDocumentStore((state) => state.saveStatus),
    setTitle: useDocumentStore.getState().setTitle,
    setPublishing: useDocumentStore.getState().setPublishing,
    setVariables: useDocumentStore.getState().setVariables,
  }
}

/** Track edits on the open editor; the file's room saves them. */
export function useDocumentAutosave(): UseDocumentAutosaveResult {
  return useDocumentPersistence()
}

export type { UseDocumentAutosaveResult }
