import { useCallback, useEffect, useRef } from "react"
import { useDebouncedCallback } from "use-debounce"
import type { PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import { toast } from "sonner"
import { logger } from "@/lib/client-logger"
import { captureSentryExceptionDeferred } from "@/lib/report-error"
import { isDesktop } from "@/lib/desktop-env"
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
  saveLocalDocumentV2,
  patchDocumentV2,
  saveDocumentSnapshot,
  saveDocumentV2,
} from "./storage"
import { markPerformance } from "@/lib/performance"
import { getStartingTemplate } from "@/lib/template-registry"
import { templateToPlateValue } from "./template-content"

// Plate operations mark the document dirty immediately, while cloud sync waits
// for an idle window. maxWait keeps a continuously edited document from
// remaining local-only indefinitely.
const CLOUD_SYNC_IDLE_MS = 5_000
const MAX_CLOUD_SYNC_INTERVAL_MS = 30_000
const SNAPSHOT_INTERVAL_MS = 5 * 60_000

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
  // These parameters describe how the document was created, not how it
  // should be opened. Leaving them in the URL makes every later hydration
  // treat the persisted draft as a fresh document again.
  url.searchParams.delete("isNew")
  url.searchParams.delete("new")
  url.searchParams.delete("template")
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
  const loadGenerationRef = useRef(0)

  const hydrate = useCallback(async (loaded: {
    id: string
    title: string
    content: Value | null
    createdAt: string | null
    folderId?: string | null
    filePath?: string | null
    publishing?: UnderleafDocument["publishing"]
    variables?: UnderleafDocument["variables"]
    cloudVersion?: number
  }, isCurrent: () => boolean = () => true) => {
    if (!isCurrent()) return
    // Read creation metadata before syncDraftUrl removes its one-shot query
    // parameters from the address bar.
    const searchParams = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null
    initialContentRef.current = loaded.content
    useDocumentStore.getState().setDocumentIdentity(loaded.id, loaded.createdAt)
    useDocumentStore.getState().setFilePath(loaded.filePath ?? null)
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
    syncDraftUrl(loaded.filePath ?? loaded.id)
    // A fresh document is immediately persisted so a later reload with
    // ?draft=... finds it instead of regenerating under a new key.
    if (loaded.content === null) {
      const templateParam = searchParams?.get("template") || undefined
      const def = templateParam ? getStartingTemplate(templateParam) : null
      const contentNodes = def ? templateToPlateValue(def) : createEmptyContent()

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
        const result: { version: number; filePath?: string } = isDesktop()
          ? await saveLocalDocumentV2(doc)
          : await saveDocumentV2(doc)
        if (result.filePath) {
          useDocumentStore.getState().setFilePath(result.filePath)
          syncDraftUrl(result.filePath)
        }
        const { version } = result
        if (!isCurrent()) return
        useDocumentStore.getState().setCloudVersion(version)
        useDocumentStore.getState().markSaved()
        useDocumentStore.getState().setSaveStatus("saved")
      } catch (err) {
        if (!isCurrent()) return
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
    if (isCurrent()) useDocumentStore.getState().setIsLoaded(true)
  }, [])

  useEffect(() => {
    const state = useDocumentStore.getState()
    if (state.id && state.id === requestedId && initialContentRef.current !== null) {
      useDocumentStore.getState().setIsLoaded(true)
      return
    }

    const controller = new AbortController()
    const generation = ++loadGenerationRef.current
    const isCurrent = () => generation === loadGenerationRef.current && !controller.signal.aborted

    ;(async () => {
      const searchParams = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null
      const urlFolderId = searchParams?.get("folder") || null
      const creationRequested = searchParams?.get("isNew") === "true" || searchParams?.get("isNew") === "1"

      // Creation flags are one-shot hints. A concrete draft id wins for cloud
      // documents so a stale URL cannot overwrite an existing document with a
      // new template. Desktop creation flows use a temporary UUID before the
      // native file has been written; do not send that UUID to the cloud API.
      if (!requestedId || (isDesktop() && creationRequested)) {
        await hydrate({
          id: requestedId || crypto.randomUUID(),
          title: "Untitled document",
          content: null,
          folderId: urlFolderId,
          createdAt: null,
        }, isCurrent)
        if (!isCurrent()) return
        return
      }

      const result = await loadDocumentV2(requestedId, { signal: controller.signal })
      if (!isCurrent()) return
      if (result.ok) {
        await hydrate({
          id: result.document.id,
          title: result.document.title,
          folderId: result.document.folderId ?? null,
          content: result.document.content as unknown as Value,
          createdAt: result.document.createdAt,
          filePath: result.filePath,
          publishing: result.document.publishing,
          variables: result.document.variables,
          cloudVersion: result.cloudVersion,
        }, isCurrent)
        if (!isCurrent()) return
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
          }, isCurrent)
          break
        case "legacy-format":
          useDocumentStore.getState().setErrorReason("legacy-format")
          useDocumentStore.getState().setFilePath(null)
          useDocumentStore.getState().setDocumentIdentity(requestedId, null)
          useDocumentStore.getState().setIsLoaded(true)
          break
        case "invalid":
          toast.error("This document has an invalid format")
          useDocumentStore.getState().setErrorReason("invalid")
          useDocumentStore.getState().setFilePath(null)
          useDocumentStore.getState().setDocumentIdentity(requestedId, null)
          useDocumentStore.getState().setIsLoaded(true)
          break
        default:
          toast.error(result.reason === "network" ? result.message : "Failed to load document")
          useDocumentStore.getState().setErrorReason("network")
          useDocumentStore.getState().setFilePath(null)
          useDocumentStore.getState().setDocumentIdentity(requestedId, null)
          useDocumentStore.getState().setIsLoaded(true)
          break
      }
    })().catch((err) => {
      if (err instanceof DOMException && err.name === "AbortError") return
      if (isCurrent()) {
        logger.warn(`[document] hydration failed: ${err instanceof Error ? err.message : String(err)}`)
        useDocumentStore.getState().setErrorReason("network")
        useDocumentStore.getState().setFilePath(null)
        useDocumentStore.getState().setIsLoaded(true)
      }
    })
    return () => controller.abort()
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
  discardPendingChanges: () => void
}

/**
 * Attach persistence to a live Plate editor. The editor remains the live
 * source of truth, while an immutable acknowledged snapshot is retained only
 * to derive a safe patch at save time. This avoids depending on Slate's
 * transient `operations` array, which is already cleared for some changes by
 * the time React's value callback runs.
 */
export function useDocumentAutosave(editor: PlateEditor): UseDocumentAutosaveResult {
  const editorRef = useRef(editor)
  editorRef.current = editor
  const boundDocumentIdRef = useRef(useDocumentStore.getState().id)

  const inFlightRef = useRef(false)
  const lastSnapshotTimeRef = useRef(0)
  const pendingSaveRef = useRef(false)
  const scheduleSaveRef = useRef<(() => void) | null>(null)
  const firstInputReportedRef = useRef(false)
  const lastSnapshotHashRef = useRef<string | null>(null)
  const acknowledgedDocumentRef = useRef<UnderleafDocument | null>(null)
  const lastToastAtRef = useRef(0)

  const cloneDocument = useCallback((document: UnderleafDocument): UnderleafDocument => {
    return JSON.parse(JSON.stringify(document)) as UnderleafDocument
  }, [])

  const currentDocument = useCallback((): UnderleafDocument | null => {
    const s = useDocumentStore.getState()
    if (!s.id || s.id !== boundDocumentIdRef.current) return null
    const now = toIsoTimestamp()
    return cloneDocument({
      version: 2,
      id: s.id,
      title: s.title,
      content: toDocumentContent(editorRef.current.children),
      folderId: s.folderId,
      variables: s.variables,
      publishing: s.publishing,
      createdAt: s.createdAt ?? now,
      updatedAt: now,
    })
  }, [cloneDocument])

  const captureSnapshot = useCallback((document: UnderleafDocument, type: "auto_save" | "manual_save") => {
    const snapshotHash = `${document.title}|${JSON.stringify(document.content)}|${JSON.stringify(document.publishing)}|${JSON.stringify(document.variables)}`
    if (type === "auto_save" && snapshotHash === lastSnapshotHashRef.current) return
    lastSnapshotHashRef.current = snapshotHash
    lastSnapshotTimeRef.current = Date.now()
    const s = useDocumentStore.getState()
    void saveDocumentSnapshot(s.filePath ?? document.id, {
      content: document.content,
      title: document.title,
      publishing: document.publishing,
      variables: document.variables,
    }, { type }).then((snapshotId) => {
      if (snapshotId) {
        logger.info("[document] snapshot saved", { type, nodeCount: document.content.length })
      } else {
        logger.warn("[document] snapshot failed", { type, nodeCount: document.content.length })
      }
    }).catch((err) => {
      logger.warn("[document] snapshot failed", { type, error: err instanceof Error ? err.message : String(err) })
    })
  }, [])

  const hasSameJson = useCallback((a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b), [])

  const patchFor = useCallback((base: UnderleafDocument, next: UnderleafDocument, baseVersion: number) => {
    const baseNodes = new Map(base.content.map((node) => [node.id, node]))
    const nextNodes = new Map(next.content.map((node) => [node.id, node]))
    const changedNodes = next.content
      .filter((node) => !hasSameJson(baseNodes.get(node.id), node))
      .map((node) => ({ id: node.id, node }))
    const deletedNodes = base.content
      .filter((node) => !nextNodes.has(node.id))
      .map((node) => ({ id: node.id, delete: true as const }))
    const baseOrder = base.content.map((node) => node.id)
    const nextOrder = next.content.map((node) => node.id)
    const orderChanged = !hasSameJson(baseOrder, nextOrder)
    const metadataChanged = !hasSameJson(
      { title: base.title, folderId: base.folderId ?? null, publishing: base.publishing, variables: base.variables },
      { title: next.title, folderId: next.folderId ?? null, publishing: next.publishing, variables: next.variables },
    )

    return {
      baseVersion,
      mutationId: crypto.randomUUID(),
      changedNodes: [...changedNodes, ...deletedNodes],
      ...(orderChanged ? { order: nextOrder } : {}),
      ...(metadataChanged ? {
        metadata: {
          title: next.title,
          folderId: next.folderId ?? null,
          publishing: next.publishing,
          variables: next.variables,
        },
      } : {}),
      updatedAt: next.updatedAt,
      isEmpty: changedNodes.length === 0 && deletedNodes.length === 0 && !orderChanged && !metadataChanged,
    }
  }, [hasSameJson])

  if (acknowledgedDocumentRef.current === null) {
    const s = useDocumentStore.getState()
    if (s.cloudVersion !== undefined && s.globalRevision === s.savedRevision) {
      const initial = currentDocument()
      if (initial) acknowledgedDocumentRef.current = initial
    }
  }

  const saveNow = useCallback(async (): Promise<void> => {
    const s = useDocumentStore.getState()
    if (!s.id || s.id !== boundDocumentIdRef.current) return
    const revision = s.globalRevision
    if (revision === s.savedRevision) {
      s.setSaveStatus("saved")
      return
    }
    if (inFlightRef.current) {
      pendingSaveRef.current = true
      return
    }

    inFlightRef.current = true
    s.setSaveStatus("saving")
    const document = currentDocument()
    if (!document) {
      inFlightRef.current = false
      return
    }
    const acknowledged = acknowledgedDocumentRef.current
    try {
      const patch = acknowledged && s.cloudVersion !== undefined
        ? patchFor(acknowledged, document, s.cloudVersion)
        : null
      if (patch?.isEmpty) {
        useDocumentStore.getState().markSaved(revision)
        useDocumentStore.getState().setSaveStatus("saved")
        return
      }
      const result: { version: number; filePath?: string } = s.filePath
        ? await saveLocalDocumentV2(document, { filePath: s.filePath })
        : patch
          ? await patchDocumentV2(s.id, patch)
          : await saveDocumentV2(document, { clientVersion: s.cloudVersion, mutationId: crypto.randomUUID() })
      const { version } = result
      if (result.filePath) s.setFilePath(result.filePath)
      s.setCloudVersion(version)
      acknowledgedDocumentRef.current = cloneDocument(document)
      s.markSaved(revision)
      if (useDocumentStore.getState().globalRevision === revision) useDocumentStore.getState().setSaveStatus("saved")

      logger.info("[document] save acknowledged", {
        mode: s.filePath ? "local" : patch ? "patch" : "put",
        mutationId: patch?.mutationId,
        version,
        changedNodeCount: patch?.changedNodes.length ?? document.content.length,
      })

      if (Date.now() - lastSnapshotTimeRef.current > SNAPSHOT_INTERVAL_MS) {
        captureSnapshot(document, "auto_save")
      }
    } catch (err) {
      if (err instanceof DocumentStorageError && err.code === "PATCH_INVARIANT_FAILED" && !s.filePath) {
        try {
          const fallback = await saveDocumentV2(document, {
            clientVersion: s.cloudVersion,
            mutationId: crypto.randomUUID(),
          })
          s.setCloudVersion(fallback.version)
          acknowledgedDocumentRef.current = cloneDocument(document)
          s.markSaved(revision)
          if (useDocumentStore.getState().globalRevision === revision) useDocumentStore.getState().setSaveStatus("saved")
          logger.warn("[document] patch invariant fallback succeeded", {
            version: fallback.version,
            changedNodeCount: document.content.length,
          })
          return
        } catch (fallbackError) {
          err = fallbackError
        }
      }
      useDocumentStore.getState().setSaveStatus(
        err instanceof DocumentStorageError && err.status === 409 ? "conflict" : "error",
      )
      const msg = err instanceof Error ? err.message : "Failed to save document"
      logger.warn("[document] autosave failed", {
        message: msg,
        status: err instanceof DocumentStorageError ? err.status : undefined,
        code: err instanceof DocumentStorageError ? err.code : undefined,
      })
      captureSentryExceptionDeferred(err instanceof Error ? err : new Error(String(err)), { context: "documentAutosave" })
      if (!(err instanceof DocumentStorageError && err.status === 409) && Date.now() - lastToastAtRef.current > 10_000) {
        lastToastAtRef.current = Date.now()
        toast.error(msg)
      }
    } finally {
      inFlightRef.current = false
      if (pendingSaveRef.current || useDocumentStore.getState().globalRevision !== revision) {
        pendingSaveRef.current = false
        scheduleSaveRef.current?.()
      }
    }
  }, [captureSnapshot, cloneDocument, currentDocument, patchFor])

  const debouncedSave = useDebouncedCallback(async () => {
    await saveNow()
  }, CLOUD_SYNC_IDLE_MS, { maxWait: MAX_CLOUD_SYNC_INTERVAL_MS })
  scheduleSaveRef.current = () => {
    void debouncedSave()
  }

  const onValueChange = useCallback(() => {
    if (useDocumentStore.getState().isApplyingRemote) return
    if (useDocumentStore.getState().id !== boundDocumentIdRef.current) return
    if (!firstInputReportedRef.current) {
      firstInputReportedRef.current = true
      markPerformance("underleaf.first-input")
    }
    useDocumentStore.getState().touchContent()
    void debouncedSave()
  }, [debouncedSave])

  const discardPendingChanges = useCallback(() => {
    debouncedSave.cancel()
    pendingSaveRef.current = false
    // Conflict recovery replaces Plate's value immediately after calling this
    // function. Capture on the next microtask so the acknowledged baseline is
    // the replacement document, not the local value being discarded.
    queueMicrotask(() => {
      const current = currentDocument()
      if (current) acknowledgedDocumentRef.current = current
      useDocumentStore.getState().markSaved(useDocumentStore.getState().globalRevision)
    })
  }, [currentDocument, debouncedSave])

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
      if (s.globalRevision === s.savedRevision) return
      // Visibility saves use the same debounced queue as autosaves. This
      // prevents two PUTs from sharing one cloud version and makes an
      // in-flight autosave's pending revision win deterministically.
      void debouncedSave.flush()
    }

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      const s = useDocumentStore.getState()
      if (s.globalRevision === s.savedRevision) return
      if (inFlightRef.current) {
        pendingSaveRef.current = true
        event.preventDefault()
        event.returnValue = ""
        return
      }
      event.preventDefault()
      event.returnValue = ""
      void debouncedSave.flush()
    }

    document.addEventListener("visibilitychange", handleVisibility)
    window.addEventListener("beforeunload", handleBeforeUnload)
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility)
      window.removeEventListener("beforeunload", handleBeforeUnload)
    }
  }, [])

  return { onValueChange, saveNow, discardPendingChanges }
}
