import { useCallback, useEffect, useRef } from "react"
import { useDebouncedCallback } from "use-debounce"
import deepEqual from "fast-deep-equal"
import type { PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import { toast } from "sonner"
import { logger } from "@/lib/client-logger"
import { captureSentryExceptionDeferred } from "@/lib/report-error"
import { isDesktop } from "@/lib/desktop-env"
import {
  createEmptyContent,
  CURRENT_DOCUMENT_SCHEMA_REVISION,
  toIsoTimestamp,
  type DocumentContent,
  type PublishingSettings,
  type UnderleafDocument,
} from "./schema"
import { useDocumentStore, resetDocumentStore, type DocumentActions, type DocumentState } from "./store"
import {
  loadDocumentV2,
  DocumentStorageError,
  getDocumentSnapshotKey,
  saveLocalDocumentV2,
  saveDocumentSnapshot,
  saveDocumentV2,
} from "./storage"
import { markPerformance } from "@/lib/performance"
import { getStartingTemplate } from "@/lib/template-registry"
import { templateToPlateValue } from "./template-content"

// Plate operations mark the document dirty immediately, while cloud sync waits
// for an idle window. maxWait keeps a continuously edited document from
// remaining local-only indefinitely.
const CLOUD_SYNC_IDLE_MS = 3_000
const MAX_CLOUD_SYNC_INTERVAL_MS = 60_000
const SNAPSHOT_INTERVAL_MS = 60_000

/**
 * Persisted content is the live editor value (`editor.children`). The Zod
 * boundary only requires id/type on top-level nodes — the same contract the
 * nodeId idCreator enforces — so this cast is the bridge to the JSON shape.
 */
function toDocumentContent(children: unknown): DocumentContent {
  return children as DocumentContent
}

function cleanPublishing(p: Record<string, unknown> = {}): Record<string, unknown> {
  return Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined))
}

function isSingleEmptyParagraph(content: unknown): boolean {
  if (!Array.isArray(content) || content.length !== 1) return false
  const first = content[0] as { type?: unknown; children?: unknown[] }
  return first?.type === "p" && Array.isArray(first?.children) && first.children.length === 1 && (first.children[0] as { text?: unknown })?.text === ""
}

/** Compare only fields persisted in the draft object. Timestamps are local
 * capture metadata and must not turn a duplicate create/save into a conflict. */
function samePersistedDocument(a: UnderleafDocument, b: UnderleafDocument): boolean {
  if (a.id !== b.id || a.title !== b.title) return false
  if ((a.folderId ?? null) !== (b.folderId ?? null)) return false
  if (!deepEqual(a.content, b.content) && (!isSingleEmptyParagraph(a.content) || !isSingleEmptyParagraph(b.content))) {
    return false
  }
  if (!deepEqual(cleanPublishing(a.publishing as Record<string, unknown>), cleanPublishing(b.publishing as Record<string, unknown>))) {
    return false
  }
  return deepEqual(a.variables ?? [], b.variables ?? [])
}

export interface UseDocumentOptions {
  selectedDraftId?: string
  templateId?: string
  folderId?: string
  isNew?: boolean
  onDraftIdChange?: (draftId: string) => void
}

export interface UseDocumentResult {
  isLoaded: boolean
  errorReason: string | null
  /** Stable initial value for the editor (only meaningful once loaded). */
  initialContent: Value | null
  id: string
  /** Native path for a desktop document. Cloud documents leave this empty. */
  filePath: string | null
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
  const requestedId = options.selectedDraftId
  const templateId = options.templateId
  const folderId = options.folderId ?? null
  const creationRequested = options.isNew === true
  const onDraftIdChange = options.onDraftIdChange

  const isLoaded = useDocumentStore((s) => s.isLoaded)
  const errorReason = useDocumentStore((s) => s.errorReason)
  const id = useDocumentStore((s) => s.id)
  const filePath = useDocumentStore((s) => s.filePath)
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
    // A fresh document is immediately persisted so a later reload with
    // ?draft=... finds it instead of regenerating under a new key.
    if (loaded.content === null) {
      const def = templateId ? getStartingTemplate(templateId) : null
      const contentNodes = def ? templateToPlateValue(def) : createEmptyContent()

      initialContentRef.current = contentNodes
      const now = toIsoTimestamp()
      const docFolderId = loaded.folderId !== undefined ? loaded.folderId : folderId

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
        schemaRevision: CURRENT_DOCUMENT_SCHEMA_REVISION,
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
          : await saveDocumentV2(doc, {
            clientVersion: loaded.cloudVersion,
            getClientVersion: () => useDocumentStore.getState().cloudVersion,
          })
        if (!isCurrent()) return
        if (result.filePath) {
          useDocumentStore.getState().setFilePath(result.filePath)
          onDraftIdChange?.(result.filePath)
        } else {
          // A route without a concrete id (for example a desktop menu action)
          // still needs to become reloadable once its first web save commits.
          onDraftIdChange?.(loaded.id)
        }
        const { version } = result
        useDocumentStore.getState().setCloudVersion(version)
        useDocumentStore.getState().markSaved()
        useDocumentStore.getState().setSaveStatus("saved")
      } catch (err) {
        if (!isCurrent()) return
        if (err instanceof DocumentStorageError && err.status === 409) {
          // A Vite/dev reload (or another tab) may have won the first create
          // for this client-generated id. If the committed document is the
          // same payload, adopt its server version instead of leaving this
          // page permanently unable to save.
          const remote = await loadDocumentV2(loaded.id, { retryNotFound: true })
          if (isCurrent() && remote.ok && samePersistedDocument(doc, remote.document)) {
            initialContentRef.current = remote.document.content as unknown as Value
            useDocumentStore.setState((state) => ({
              ...state,
              id: remote.document.id,
              title: remote.document.title,
              folderId: remote.document.folderId ?? null,
              publishing: remote.document.publishing,
              variables: remote.document.variables,
              createdAt: remote.document.createdAt,
              cloudVersion: remote.cloudVersion,
              savedRevision: state.globalRevision,
              saveStatus: "saved",
              errorReason: null,
            }))
            onDraftIdChange?.(remote.document.id)
            return
          }
        }
        useDocumentStore.getState().setSaveStatus("error")
        logger.warn(`[document] initial save failed: ${err instanceof Error ? err.message : String(err)}`)
        captureSentryExceptionDeferred(err instanceof Error ? err : new Error(String(err)), { context: "initialDocumentSave" })
      }
    } else {
      onDraftIdChange?.(loaded.filePath ?? loaded.id)
      // Hydration itself is not an edit. The metadata setters above advance
      // the local revision, so acknowledge that revision before the editor
      // mounts and starts reporting real changes.
      useDocumentStore.getState().markSaved()
      useDocumentStore.getState().setSaveStatus("saved")
    }
    if (isCurrent()) useDocumentStore.getState().setIsLoaded(true)
  }, [folderId, onDraftIdChange, templateId])

  useEffect(() => {
    const state = useDocumentStore.getState()
    if (state.id && state.id === requestedId && initialContentRef.current !== null) {
      useDocumentStore.getState().setIsLoaded(true)
      return
    }
    if (state.id && requestedId && state.id !== requestedId) {
      resetDocumentStore()
    }

    const controller = new AbortController()
    const generation = ++loadGenerationRef.current
    const isCurrent = () => generation === loadGenerationRef.current && !controller.signal.aborted

    ;(async () => {
      // Creation flags are one-shot hints. A concrete draft id wins for cloud
      // documents so a stale URL cannot overwrite an existing document with a
      // new template. Desktop creation flows use a temporary UUID before the
      // native file has been written; do not send that UUID to the cloud API.
      if (!requestedId || (isDesktop() && creationRequested)) {
        await hydrate({
          id: requestedId || crypto.randomUUID(),
          title: "Untitled document",
          content: null,
          folderId,
          createdAt: null,
        }, isCurrent)
        if (!isCurrent()) return
        return
      }

      const result = await loadDocumentV2(requestedId, { signal: controller.signal, retryNotFound: !creationRequested })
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
          if (!creationRequested) {
            toast.error("Document not found — opening a new document")
          }
          await hydrate({
            id: requestedId || crypto.randomUUID(),
            title: "Untitled document",
            content: null,
            folderId,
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
  }, [creationRequested, folderId, hydrate, requestedId])

  return {
    isLoaded,
    errorReason,
    initialContent: initialContentRef.current,
    id,
    filePath,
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
  saveNow: (options?: { keepalive?: boolean; manualSnapshot?: boolean }) => Promise<void>
  saveBarrier: () => Promise<{ success: boolean; version: number }>
  discardPendingChanges: () => void
}

/**
 * Attach persistence to a live Plate editor. Plate owns the live value; a
 * save captures one validated full-document snapshot. R2 stores full document
 * objects, so persistence is deliberately scheduled after a meaningful idle
 * window and never runs in the keystroke handler.
 */
export function useDocumentAutosave(editor: PlateEditor): UseDocumentAutosaveResult {
  const editorRef = useRef(editor)
  editorRef.current = editor
  const boundDocumentIdRef = useRef(useDocumentStore.getState().id)

  const inFlightRef = useRef(false)
  const saveGenerationRef = useRef(0)
  const currentMutationIdRef = useRef<string>(crypto.randomUUID())
  const lastDirtyRevisionRef = useRef<number>(0)
  const lastSnapshotTimeRef = useRef(0)
  const pendingSaveRef = useRef(false)
  const pendingKeepaliveRef = useRef(false)
  const scheduleSaveRef = useRef<((options?: { keepalive?: boolean }) => void) | null>(null)
  const firstInputReportedRef = useRef(false)
  const lastSnapshotHashRef = useRef<string | null>(null)
  const lastToastAtRef = useRef(0)

  const currentDocument = useCallback((): UnderleafDocument | null => {
    const s = useDocumentStore.getState()
    if (!s.id || s.id !== boundDocumentIdRef.current) return null
    const now = toIsoTimestamp()
    // The storage adapters validate and serialize synchronously before their
    // first await, so retaining Plate's value here is safe and avoids cloning a
    // large document on every idle save. The V2 storage boundary remains the
    // owner of the immutable serialized payload.
    return {
      version: 2,
      schemaRevision: CURRENT_DOCUMENT_SCHEMA_REVISION,
      id: s.id,
      title: s.title,
      content: toDocumentContent(editorRef.current.children),
      folderId: s.folderId,
      variables: s.variables,
      publishing: s.publishing,
      createdAt: s.createdAt ?? now,
      updatedAt: now,
    }
  }, [])

  const canUseKeepalive = useCallback((): boolean => {
    const document = currentDocument()
    if (!document) return false
    // Mirror storage.ts' body cap, including the small mutation-id overhead.
    // Browsers reject oversized keepalive requests rather than reliably
    // completing them after the page starts unloading.
    const body = JSON.stringify({ ...document, clientVersion: useDocumentStore.getState().cloudVersion, mutationId: "m".repeat(36) })
    return new Blob([body]).size <= 60_000
  }, [currentDocument])

  const captureSnapshot = useCallback((document: UnderleafDocument, type: "auto_save" | "manual_save") => {
    const snapshotHash = `${document.title}|${JSON.stringify(document.content)}|${JSON.stringify(document.publishing)}|${JSON.stringify(document.variables)}`
    if (type === "auto_save" && snapshotHash === lastSnapshotHashRef.current) return
    const s = useDocumentStore.getState()
    const targetKey = getDocumentSnapshotKey(s.filePath, document.id)
    void saveDocumentSnapshot(targetKey, {
      content: document.content,
      title: document.title,
      publishing: document.publishing,
      variables: document.variables,
    }, { type }).then((snapshotId) => {
      if (snapshotId) {
        // Do not suppress the next save until persistence has actually
        // succeeded. Otherwise a transient snapshot failure leaves history
        // stale for a full cadence interval.
        lastSnapshotHashRef.current = snapshotHash
        lastSnapshotTimeRef.current = Date.now()
        useDocumentStore.getState().bumpSnapshotRevision()
        logger.info("[document] snapshot saved", { type, nodeCount: document.content.length })
      } else {
        logger.warn("[document] snapshot failed", { type, nodeCount: document.content.length })
      }
    }).catch((err) => {
      logger.warn("[document] snapshot failed", { type, error: err instanceof Error ? err.message : String(err) })
    })
  }, [])

  const saveNow = useCallback(async (options: { keepalive?: boolean; manualSnapshot?: boolean } = {}): Promise<void> => {
    const s = useDocumentStore.getState()
    if (!s.id || s.id !== boundDocumentIdRef.current) return
    const revision = s.globalRevision
    if (revision === s.savedRevision) {
      s.setSaveStatus("saved")
      if (options.manualSnapshot) {
        const doc = currentDocument()
        if (doc) captureSnapshot(doc, "manual_save")
      }
      return
    }
    if (inFlightRef.current) {
      pendingSaveRef.current = true
      pendingKeepaliveRef.current ||= options.keepalive === true
      return
    }

    const currentGeneration = ++saveGenerationRef.current
    if (lastDirtyRevisionRef.current !== revision) {
      lastDirtyRevisionRef.current = revision
      currentMutationIdRef.current = crypto.randomUUID()
    }
    const mutationId = currentMutationIdRef.current

    inFlightRef.current = true
    s.setSaveStatus("saving")
    const captureStarted = typeof performance !== "undefined" ? performance.now() : 0
    const document = currentDocument()
    const captureMs = captureStarted > 0 ? Math.round(performance.now() - captureStarted) : null
    if (!document) {
      inFlightRef.current = false
      return
    }
    markPerformance("underleaf.save-snapshot-captured", {
      captureMs,
      nodeCount: document.content.length,
      revision,
    })
    let reconciledConflict = false
    let result: { version: number; filePath?: string }
    try {
      try {
        result = s.filePath
          ? await saveLocalDocumentV2(document, { filePath: s.filePath })
          : await saveDocumentV2(document, {
            clientVersion: s.cloudVersion,
            getClientVersion: () => useDocumentStore.getState().cloudVersion,
            mutationId,
            keepalive: options.keepalive === true,
          })
      } catch (err) {
        if (!(err instanceof DocumentStorageError && err.status === 409)) throw err

        // Reloads can make a clean document look dirty in the new editor while
        // the old page's save is committing. If the remote payload is
        // equivalent in all persisted fields, adopt its server version instead
        // of doing an unnecessary re-save or falsely failing.
        const remote = await loadDocumentV2(document.id, { retryNotFound: true })
        if (!remote.ok || !samePersistedDocument(document, remote.document)) throw err

        result = await saveDocumentV2(document, {
          clientVersion: remote.cloudVersion,
          getClientVersion: () => remote.cloudVersion,
          mutationId,
          keepalive: options.keepalive === true,
        })
        reconciledConflict = true
      }

      if (saveGenerationRef.current !== currentGeneration) return
      if (useDocumentStore.getState().id !== boundDocumentIdRef.current) return

      const { version } = result
      if (result.filePath) s.setFilePath(result.filePath)
      s.setCloudVersion(version)
      s.markSaved(revision)
      if (useDocumentStore.getState().globalRevision === revision) useDocumentStore.getState().setSaveStatus("saved")

      logger.info("[document] save acknowledged", {
        mode: s.filePath ? "local" : "put",
        version,
        changedNodeCount: document.content.length,
        reconciledConflict,
      })

      if (options.manualSnapshot) {
        captureSnapshot(document, "manual_save")
      } else if (Date.now() - lastSnapshotTimeRef.current > SNAPSHOT_INTERVAL_MS) {
        captureSnapshot(document, "auto_save")
      }
    } catch (err) {
      if (saveGenerationRef.current !== currentGeneration) return
      if (useDocumentStore.getState().id !== boundDocumentIdRef.current) return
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
      if (saveGenerationRef.current === currentGeneration && useDocumentStore.getState().id === boundDocumentIdRef.current) {
        if (pendingSaveRef.current || useDocumentStore.getState().globalRevision !== revision) {
          const keepalive = pendingKeepaliveRef.current
          pendingSaveRef.current = false
          pendingKeepaliveRef.current = false
          scheduleSaveRef.current?.({ keepalive })
        }
      }
    }
  }, [captureSnapshot, currentDocument])

  const debouncedSave = useDebouncedCallback(async () => {
    await saveNow()
  }, CLOUD_SYNC_IDLE_MS, { maxWait: MAX_CLOUD_SYNC_INTERVAL_MS })
  scheduleSaveRef.current = (options = {}) => {
    if (options.keepalive) {
      debouncedSave.cancel()
      void saveNow(options)
    } else {
      void debouncedSave()
    }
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
    saveGenerationRef.current += 1
    // Conflict recovery replaces Plate's value immediately after this call.
    // Mark the replacement revision acknowledged on the next microtask.
    queueMicrotask(() => {
      useDocumentStore.getState().markSaved(useDocumentStore.getState().globalRevision)
    })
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
      debouncedSave.cancel()
      void saveNow({ keepalive: true })
    }
    return () => {
      flush()
      debouncedSave.cancel()
    }
  }, [debouncedSave, saveNow])

  // Page-hide + beforeunload best-effort saves. The editor keeps its own undo
  // history across saves, so a queued save always persists latest children.
  useEffect(() => {
    const handleVisibility = () => {
      if (!document.hidden) return
      const s = useDocumentStore.getState()
      if (s.globalRevision === s.savedRevision) return
      const keepalive = canUseKeepalive()
      debouncedSave.cancel()
      void saveNow({ keepalive })
    }

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      const s = useDocumentStore.getState()
      if (s.globalRevision === s.savedRevision) return
      const keepalive = canUseKeepalive()
      // A small payload can use a keepalive request without delaying
      // navigation. Preserve the browser prompt fallback for oversized
      // payloads and an already-running non-keepalive save, both of which
      // cannot be made reliable after unload.
      if (!keepalive || inFlightRef.current) {
        event.preventDefault()
        event.returnValue = ""
      }
      debouncedSave.cancel()
      void saveNow({ keepalive })
    }

    document.addEventListener("visibilitychange", handleVisibility)
    window.addEventListener("beforeunload", handleBeforeUnload)
    window.addEventListener("pagehide", handleVisibility)
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility)
      window.removeEventListener("beforeunload", handleBeforeUnload)
      window.removeEventListener("pagehide", handleVisibility)
    }
  }, [canUseKeepalive, debouncedSave, saveNow])

  const saveBarrier = useCallback(async (): Promise<{ success: boolean; version: number }> => {
    debouncedSave.cancel()
    let s = useDocumentStore.getState()
    if (s.globalRevision === s.savedRevision && s.saveStatus === "saved") {
      return { success: true, version: s.cloudVersion ?? 0 }
    }

    for (let attempt = 0; attempt < 60; attempt += 1) {
      await saveNow()
      s = useDocumentStore.getState()
      if (s.globalRevision === s.savedRevision && s.saveStatus === "saved") {
        return { success: true, version: s.cloudVersion ?? 0 }
      }
      if (s.saveStatus === "error" || s.saveStatus === "conflict") {
        return { success: false, version: s.cloudVersion ?? 0 }
      }
      await new Promise((resolve) => setTimeout(resolve, 50))
    }

    s = useDocumentStore.getState()
    const success = s.globalRevision === s.savedRevision && s.saveStatus === "saved"
    return { success, version: s.cloudVersion ?? 0 }
  }, [debouncedSave, saveNow])

  return { onValueChange, saveNow, saveBarrier, discardPendingChanges }
}
