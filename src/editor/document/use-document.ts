import { useCallback, useEffect, useRef } from "react"
import { useDebouncedCallback } from "use-debounce"
import type { PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import { toast } from "sonner"
import { logger } from "@/lib/client-logger"
import { captureSentryExceptionDeferred } from "@/lib/report-error"
import {
  createEmptyContent,
  toIsoTimestamp,
  type DocumentContent,
  type PublishingSettings,
  type UnderleafDocument,
} from "./schema"
import { useDocumentStore, type DocumentActions, type DocumentState } from "./store"
import {
  loadDocumentV2,
  DocumentStorageError,
  saveDocumentSnapshot,
  saveDocumentV2,
} from "./storage"
import { markPerformance } from "@/lib/performance"
import { getStartingTemplate, createDefaultBlocks } from "@/lib/template-registry"
import { blocksToPlateNodes } from "./block-bridge"

const AUTOSAVE_DELAY_MS = 1500
const SNAPSHOT_INTERVAL_MS = 60_000

function getDraftIdFromUrl(): string | null {
  if (typeof window === "undefined") return null
  return new URLSearchParams(window.location.search).get("draft")
}

/**
 * Persisted content is the live editor value (`editor.children`). The Zod
 * boundary only requires id/type on top-level nodes — the same contract the
 * nodeId idCreator enforces — so this cast is the bridge to the JSON shape.
 */
function toDocumentContent(children: unknown): DocumentContent {
  return children as DocumentContent
}

function syncDraftUrl(draftId: string): void {
  if (typeof window === "undefined") return
  const url = new URL(window.location.href)
  url.searchParams.set("draft", draftId)
  window.history.replaceState(window.history.state, "", url)
}

export interface UseDocumentOptions {
  selectedDraftId?: string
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
 * Loads (or creates) an UnderleafDocument V2 and exposes its metadata.
 *
 * The hook owns identity + metadata only. Content lives in Plate: after a
 * successful load the document is handed to the editor as initial `value`,
 * and `useDocumentAutosave(editor)` persists `editor.children` directly.
 */
export function useDocument(options: UseDocumentOptions = {}): UseDocumentResult {
  const requestedId = options.selectedDraftId ?? getDraftIdFromUrl()

  const isLoaded = useDocumentStore((s) => s.isLoaded)
  const errorReason = useDocumentStore((s) => s.errorReason)
  const id = useDocumentStore((s) => s.id)
  const title = useDocumentStore((s) => s.title)
  const publishing = useDocumentStore((s) => s.publishing)
  const variables = useDocumentStore((s) => s.variables)
  const saveStatus = useDocumentStore((s) => s.saveStatus)

  const initialContentRef = useRef<Value | null>(null)
  const lastRequestedIdRef = useRef<string | null | undefined>(undefined)

  const hydrate = useCallback(async (loaded: {
    id: string
    title: string
    content: Value | null
    createdAt: string | null
    folderId?: string | null
    publishing?: UnderleafDocument["publishing"]
    variables?: UnderleafDocument["variables"]
    cloudVersion?: number
  }) => {
    initialContentRef.current = loaded.content
    useDocumentStore.getState().setDocumentIdentity(loaded.id, loaded.createdAt)
    useDocumentStore.getState().setCloudVersion(loaded.cloudVersion)
    useDocumentStore.getState().setTitle(loaded.title)
    if (loaded.folderId !== undefined) {
      useDocumentStore.getState().setFolderId(loaded.folderId)
    }
    if (loaded.publishing !== undefined) {
      useDocumentStore.getState().setPublishing(loaded.publishing)
    }
    if (loaded.variables !== undefined) {
      useDocumentStore.getState().setVariables(loaded.variables)
    }
    useDocumentStore.getState().setErrorReason(null)
    syncDraftUrl(loaded.id)
    // A fresh document is immediately persisted so a later reload with
    // ?draft=... finds it instead of regenerating under a new key.
    if (loaded.content === null) {
      const searchParams = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null
      const templateParam = searchParams?.get("template") || undefined
      const def = templateParam ? getStartingTemplate(templateParam) : null
      const initialBlocks = def ? createDefaultBlocks(def) : []
      const contentNodes = initialBlocks.length > 0 ? blocksToPlateNodes(initialBlocks) : createEmptyContent()

      initialContentRef.current = contentNodes
      const now = toIsoTimestamp()
      const urlFolderId = searchParams?.get("folder") || null
      const docFolderId = loaded.folderId !== undefined ? loaded.folderId : urlFolderId

      const docPublishing: PublishingSettings = loaded.publishing ?? (def?.pdfDefaults ? {
        margin: def.pdfDefaults.margin as PublishingSettings["margin"],
        paperSize: typeof def.pdfDefaults.paperSize === "string" ? def.pdfDefaults.paperSize : undefined,
        pageNumbers: typeof def.pdfDefaults.pageNumbers === "boolean" ? def.pdfDefaults.pageNumbers : undefined,
        header: typeof def.pdfDefaults.header === "boolean" ? def.pdfDefaults.header : undefined,
        footer: typeof def.pdfDefaults.footer === "boolean" ? def.pdfDefaults.footer : undefined,
        coverPage: def.pdfDefaults.coverPage as Record<string, unknown> | undefined,
      } : {})

      const docTitle = loaded.title && loaded.title !== "Untitled document"
        ? loaded.title
        : (def && def.id !== "blank" && def.id !== "welcome" ? def.name : loaded.title || "Untitled document")

      const doc: UnderleafDocument = {
        version: 2,
        id: loaded.id,
        title: docTitle,
        content: toDocumentContent(contentNodes),
        folderId: docFolderId,
        variables: loaded.variables ?? [],
        publishing: docPublishing,
        createdAt: now,
        updatedAt: now,
      }
      useDocumentStore.getState().setDocumentIdentity(loaded.id, now)
      useDocumentStore.getState().setTitle(docTitle)
      if (docFolderId) {
        useDocumentStore.getState().setFolderId(docFolderId)
      }
      if (docPublishing) {
        useDocumentStore.getState().setPublishing(docPublishing)
      }
      useDocumentStore.getState().setSaveStatus("saving")
      try {
        const { version } = await saveDocumentV2(doc)
        useDocumentStore.getState().setCloudVersion(version)
        useDocumentStore.getState().markSaved()
        useDocumentStore.getState().setSaveStatus("saved")
      } catch (err) {
        useDocumentStore.getState().setSaveStatus("error")
        logger.warn(`[document] initial save failed: ${err instanceof Error ? err.message : String(err)}`)
        captureSentryExceptionDeferred(err instanceof Error ? err : new Error(String(err)), { context: "initialDocumentSave" })
      }
    } else {
      // Hydration itself is not an edit. The metadata setters above advance
      // the local revision, so acknowledge that revision before the editor
      // mounts and starts reporting real changes.
      useDocumentStore.getState().markSaved()
      useDocumentStore.getState().setSaveStatus("saved")
    }
    useDocumentStore.getState().setIsLoaded(true)
  }, [])

  useEffect(() => {
    if (requestedId === lastRequestedIdRef.current) return
    lastRequestedIdRef.current = requestedId

    const state = useDocumentStore.getState()
    if (state.id && state.id === requestedId && initialContentRef.current !== null) {
      useDocumentStore.getState().setIsLoaded(true)
      return
    }

    ;(async () => {
      const searchParams = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null
      const isNewParam = searchParams?.get("isNew") === "true" || searchParams?.get("isNew") === "1" || searchParams?.get("new") === "true"
      const templateParam = searchParams?.get("template") || null
      const urlFolderId = searchParams?.get("folder") || null

      if (!requestedId || isNewParam || templateParam !== null) {
        await hydrate({
          id: requestedId || crypto.randomUUID(),
          title: "Untitled document",
          content: null,
          folderId: urlFolderId,
          createdAt: null,
        })
        return
      }

      const result = await loadDocumentV2(requestedId)
      if (result.ok) {
        await hydrate({
          id: result.document.id,
          title: result.document.title,
          folderId: result.document.folderId ?? null,
          content: result.document.content as unknown as Value,
          createdAt: result.document.createdAt,
          publishing: result.document.publishing,
          variables: result.document.variables,
          cloudVersion: result.cloudVersion,
        })
        return
      }
      switch (result.reason) {
        case "not-found":
          toast.error("Document not found — opening a new document")
          await hydrate({
            id: requestedId || crypto.randomUUID(),
            title: "Untitled document",
            content: null,
            createdAt: null,
          })
          break
        case "legacy-format":
          useDocumentStore.getState().setErrorReason("legacy-format")
          useDocumentStore.getState().setDocumentIdentity(requestedId, null)
          useDocumentStore.getState().setIsLoaded(true)
          break
        case "invalid":
          toast.error("This document has an invalid format")
          useDocumentStore.getState().setErrorReason("invalid")
          useDocumentStore.getState().setDocumentIdentity(requestedId, null)
          useDocumentStore.getState().setIsLoaded(true)
          break
        default:
          toast.error(result.reason === "network" ? result.message : "Failed to load document")
          useDocumentStore.getState().setErrorReason("network")
          useDocumentStore.getState().setDocumentIdentity(requestedId, null)
          useDocumentStore.getState().setIsLoaded(true)
          break
      }
    })()
  }, [requestedId, hydrate])

  return {
    isLoaded,
    errorReason,
    initialContent: initialContentRef.current,
    id,
    title,
    publishing,
    variables,
    saveStatus,
    setTitle: useDocumentStore.getState().setTitle,
    setPublishing: useDocumentStore.getState().setPublishing,
    setVariables: useDocumentStore.getState().setVariables,
  }
}

export interface UseDocumentAutosaveResult {
  onValueChange: () => void
  saveNow: () => Promise<void>
}

/**
 * Attach persistence to a live Plate editor: bumps dirtiness on every
 * `editor.children` change and debounce-saves the current value directly into
 * the persisted UnderleafDocument. No Block[], no Markdown bridge, no
 * mirrored content state — snapshots store the Plate value as-is.
 */
export function useDocumentAutosave(editor: PlateEditor): UseDocumentAutosaveResult {
  const editorRef = useRef(editor)
  editorRef.current = editor

  const lastSavedRevisionRef = useRef(useDocumentStore.getState().savedRevision)
  const inFlightRef = useRef(false)
  const lastSnapshotTimeRef = useRef(0)
  const pendingSaveRef = useRef(false)
  const scheduleSaveRef = useRef<(() => void) | null>(null)
  const firstInputReportedRef = useRef(false)

  const captureSnapshot = useCallback((type: "auto_save" | "manual_save") => {
    const s = useDocumentStore.getState()
    if (!s.id || s.saveStatus === "saving") return
    lastSnapshotTimeRef.current = Date.now()
    void saveDocumentSnapshot(s.id, {
      content: toDocumentContent(editorRef.current.children),
      title: s.title,
      publishing: s.publishing,
      variables: s.variables,
    }, { type }).catch((err) => {
      logger.warn(`[document] snapshot failed: ${err instanceof Error ? err.message : String(err)}`)
    })
  }, [])

  const saveNow = useCallback(async (): Promise<void> => {
    const s = useDocumentStore.getState()
    const revision = s.globalRevision
    if (revision === lastSavedRevisionRef.current) {
      s.setSaveStatus("saved")
      return
    }
    if (inFlightRef.current) {
      pendingSaveRef.current = true
      return
    }

    inFlightRef.current = true
    s.setSaveStatus("saving")
    const now = toIsoTimestamp()
    const document: UnderleafDocument = {
      version: 2,
      id: s.id,
      title: s.title,
      content: toDocumentContent(editorRef.current.children),
      folderId: s.folderId,
      variables: s.variables,
      publishing: s.publishing,
      createdAt: s.createdAt ?? now,
      updatedAt: now,
    }
    try {
      const { version } = await saveDocumentV2(document, {
        clientVersion: s.cloudVersion,
      })
      s.setCloudVersion(version)
      lastSavedRevisionRef.current = revision
      s.markSaved(revision)
      if (useDocumentStore.getState().globalRevision === revision) {
        s.setSaveStatus("saved")
      }

      if (Date.now() - lastSnapshotTimeRef.current > SNAPSHOT_INTERVAL_MS) {
        captureSnapshot("auto_save")
      }
    } catch (err) {
      useDocumentStore.getState().setSaveStatus(
        err instanceof DocumentStorageError && err.status === 409 ? "conflict" : "error",
      )
      const msg = err instanceof Error ? err.message : "Failed to save document"
      logger.warn(`[document] autosave failed: ${msg}`)
      captureSentryExceptionDeferred(err instanceof Error ? err : new Error(String(err)), { context: "documentAutosave" })
      if (!(err instanceof DocumentStorageError && err.status === 409)) {
        toast.error(msg)
      }
    } finally {
      inFlightRef.current = false
      if (pendingSaveRef.current || useDocumentStore.getState().globalRevision !== revision) {
        pendingSaveRef.current = false
        scheduleSaveRef.current?.()
      }
    }
  }, [captureSnapshot])

  const debouncedSave = useDebouncedCallback(async () => {
    await saveNow()
  }, AUTOSAVE_DELAY_MS)
  scheduleSaveRef.current = () => {
    void debouncedSave()
  }

  const onValueChange = useCallback(() => {
    if (!firstInputReportedRef.current) {
      firstInputReportedRef.current = true
      markPerformance("underleaf.first-input")
    }
    useDocumentStore.getState().touchContent()
    void debouncedSave()
  }, [debouncedSave])

  // Metadata changes (title, publishing, variables) take the same debounced
  // save path — content is read from the editor at save time.
  useEffect(() => {
    let previous = useDocumentStore.getState()
    const unsubscribe = useDocumentStore.subscribe((state, prev) => {
      if (state.globalRevision !== prev.globalRevision && (
        state.title !== previous.title
        || state.publishing !== previous.publishing
        || state.variables !== previous.variables
        || state.folderId !== previous.folderId
      )) {
        void debouncedSave()
      }
      previous = state
    })
    return () => {
      unsubscribe()
    }
  }, [debouncedSave])

  useEffect(() => {
    const flush = () => {
      void debouncedSave.flush()
    }
    return () => {
      flush()
      debouncedSave.cancel()
    }
  }, [debouncedSave])

  // Page-hide + beforeunload best-effort saves. The editor keeps its own undo
  // history across saves, so a queued save always persists latest children.
  useEffect(() => {
    const handleVisibility = () => {
      if (!document.hidden) return
      const s = useDocumentStore.getState()
      if (s.globalRevision === s.savedRevision || inFlightRef.current) return
      const revision = s.globalRevision
      const now = toIsoTimestamp()
      const doc: UnderleafDocument = {
        version: 2,
        id: s.id,
        title: s.title,
        content: toDocumentContent(editorRef.current.children),
        folderId: s.folderId,
        variables: s.variables,
        publishing: s.publishing,
        createdAt: s.createdAt ?? now,
        updatedAt: now,
      }
      saveDocumentV2(doc, { clientVersion: s.cloudVersion, keepalive: true })
        .then(({ version }) => {
          const current = useDocumentStore.getState()
          current.setCloudVersion(version)
          lastSavedRevisionRef.current = revision
          current.markSaved(revision)
        })
        .catch((err) => {
          logger.warn(`[document] visibility save failed: ${err instanceof Error ? err.message : String(err)}`)
          captureSentryExceptionDeferred(err instanceof Error ? err : new Error(String(err)), { context: "visibilityChangeSave" })
        })
    }

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      const s = useDocumentStore.getState()
      if (s.globalRevision === s.savedRevision || inFlightRef.current) return
      event.preventDefault()
      event.returnValue = ""
      const revision = s.globalRevision
      const now = toIsoTimestamp()
      const doc: UnderleafDocument = {
        version: 2,
        id: s.id,
        title: s.title,
        content: toDocumentContent(editorRef.current.children),
        folderId: s.folderId,
        variables: s.variables,
        publishing: s.publishing,
        createdAt: s.createdAt ?? now,
        updatedAt: now,
      }
      saveDocumentV2(doc, { clientVersion: s.cloudVersion, keepalive: true })
        .then(({ version }) => {
          const current = useDocumentStore.getState()
          current.setCloudVersion(version)
          lastSavedRevisionRef.current = revision
          current.markSaved(revision)
        })
        .catch((err) => {
          logger.warn(`[document] beforeunload save failed: ${err instanceof Error ? err.message : String(err)}`)
        })
    }

    document.addEventListener("visibilitychange", handleVisibility)
    window.addEventListener("beforeunload", handleBeforeUnload)
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility)
      window.removeEventListener("beforeunload", handleBeforeUnload)
    }
  }, [])

  return { onValueChange, saveNow }
}
