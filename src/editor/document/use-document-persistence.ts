import { useCallback, useEffect, useRef } from "react"
import type { PlateEditor } from "platejs/react"
import { toast } from "sonner"

import { logger } from "@/lib/client-logger"
import { createOnlinePort } from "@/lib/browser-ports"
import { captureSentryExceptionDeferred } from "@/lib/report-error"
import { markPerformance } from "@/lib/performance"
import { Analytics } from "@/lib/analytics"
import {
  CURRENT_DOCUMENT_SCHEMA_REVISION,
  toIsoTimestamp,
  type UnderleafDocument,
  UNDERLEAF_DOCUMENT_SCHEMA,
} from "./schema"
import { useDocumentStore } from "./store"
import {
  DocumentStorageError,
} from "./storage"
import { toDocumentContent } from "./document-persistence-utils"
import {
  isDocumentConflictError,
  saveDocumentWithConflictRecovery,
  type RemoteConflictSnapshot,
} from "./document-save-attempt"
import { useDocumentSnapshots } from "./use-document-snapshots"
import { useDocumentChangeFeed } from "./use-document-change-feed"
import { registerDocumentSwitchFlush } from "./document-switch-lifecycle"
import {
  AUTOSAVE_RETRY_MAX_MS,
  createAutosaveState,
  reduceAutosave,
  type AutosaveEvent,
  type AutosaveState,
} from "./autosave-state-machine"
import type { DocumentPageLifecycleOptions } from "./use-document-page-lifecycle"
import { createDocumentConflict } from "./document-conflict"
import { awaitDocumentSaveBarrier } from "./document-save-barrier"
import { detachDocumentData } from "@underleaf/contracts/document-integrity"

/** While a live room owns persistence, REST saves and the change feed stand down. */
const isLive = () => {
  const state = useDocumentStore.getState()
  // A local-file session never saves through REST: the file is its stored copy.
  return state.liveMode === "live" || state.live.sessionId !== null
}

export const CLOUD_SYNC_IDLE_MS = 3_000
export const MAX_CLOUD_SYNC_INTERVAL_MS = 60_000

export interface DocumentSaveOptions {
  keepalive?: boolean
  manualSnapshot?: boolean
  /** Internal page-lifecycle marker; unlike keepalive it also covers large bodies. */
  flush?: boolean
}

export interface UseDocumentAutosaveResult {
  onValueChange: () => void
  saveNow: (options?: DocumentSaveOptions) => Promise<void>
  saveBarrier: () => Promise<{ success: boolean; version: number }>
  discardPendingChanges: () => void
}

export interface UseDocumentPersistenceResult extends UseDocumentAutosaveResult {
  pageLifecycle: DocumentPageLifecycleOptions
}

const browserOnlinePort = createOnlinePort()

function isOffline(): boolean {
  return !browserOnlinePort.isOnline()
}

function failureKind(error: unknown): "retryable" | "offline" | "conflict" | "fatal" {
  if (isDocumentConflictError(error)) return "conflict"
  if (isOffline()) return "offline"
  if (error instanceof DOMException && error.name === "AbortError") return "fatal"
  const status = error instanceof DocumentStorageError
    ? error.status
    : error && typeof error === "object" && typeof (error as { status?: unknown }).status === "number"
      ? (error as { status: number }).status
      : undefined
  if (status !== undefined && status > 0 && status < 500 && status !== 429 && status !== 408) {
    return "fatal"
  }
  // Transport failures often surface as a TypeError (for example a dropped
  // connection while the browser still reports itself online). Treat unknown
  // transport errors as retryable; adapters already normalize permanent HTTP
  // failures into a status-bearing DocumentStorageError above.
  return "retryable"
}

function messageFor(error: unknown): string {
  return error instanceof Error ? error.message : "Failed to save document"
}

/**
 * Persistence owner for a live Plate editor. The editor value is captured
 * only when an autosave starts; metadata and revision bookkeeping stay in the
 * document store. The reducer in autosave-state-machine models every save
 * transition while this hook owns timers and repository effects.
 */
export function useDocumentPersistence(editor: PlateEditor): UseDocumentPersistenceResult {
  const editorRef = useRef(editor)
  editorRef.current = editor
  const boundDocumentIdRef = useRef(useDocumentStore.getState().id)
  const machineRef = useRef<AutosaveState | null>(null)
  const inFlightRef = useRef(false)
  const saveGenerationRef = useRef(0)
  const currentMutationIdRef = useRef<string>(crypto.randomUUID())
  const retryDocumentRef = useRef<{ revision: number; document: UnderleafDocument; clientVersion?: number } | null>(null)
  const pendingManualSnapshotRef = useRef(false)
  const lastDirtyRevisionRef = useRef(0)
  const firstInputReportedRef = useRef(false)
  const lastToastAtRef = useRef(0)
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const maxTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scheduleSaveRef = useRef<((options?: { keepalive?: boolean; flush?: boolean; immediate?: boolean }) => void) | null>(null)

  const { captureSnapshot, shouldCaptureAutoSnapshot } = useDocumentSnapshots()

  const syncMachine = useCallback((): AutosaveState => {
    const state = useDocumentStore.getState()
    const machine = machineRef.current
    if (!machine) {
      machineRef.current = createAutosaveState(state.globalRevision, state.savedRevision)
    } else if (machine.inFlightRevision === null) {
      machineRef.current = {
        ...machine,
        dirtyRevision: state.globalRevision,
        savedRevision: state.savedRevision,
        phase: state.globalRevision === state.savedRevision
          ? "clean"
          : (machine.phase === "clean" ? "scheduled" : machine.phase),
      }
    }
    return machineRef.current!
  }, [])

  const transition = useCallback((event: AutosaveEvent): AutosaveState => {
    const next = reduceAutosave(syncMachine(), event)
    machineRef.current = next
    return next
  }, [syncMachine])

  const clearScheduledTimers = useCallback(() => {
    if (idleTimerRef.current !== null) clearTimeout(idleTimerRef.current)
    if (maxTimerRef.current !== null) clearTimeout(maxTimerRef.current)
    if (retryTimerRef.current !== null) clearTimeout(retryTimerRef.current)
    idleTimerRef.current = null
    maxTimerRef.current = null
    retryTimerRef.current = null
  }, [])

  const currentDocument = useCallback((): UnderleafDocument | null => {
    const state = useDocumentStore.getState()
    if (!state.id || state.id !== boundDocumentIdRef.current) return null
    const now = toIsoTimestamp()
    return detachDocumentData(UNDERLEAF_DOCUMENT_SCHEMA.parse({
      version: 2,
      schemaRevision: CURRENT_DOCUMENT_SCHEMA_REVISION,
      id: state.id,
      title: state.title,
      content: toDocumentContent(editorRef.current.children),
      variables: state.variables,
      publishing: state.publishing,
      createdAt: state.createdAt ?? now,
      updatedAt: now,
    }))
  }, [])

  const canUseKeepalive = useCallback((): boolean => {
    if (useDocumentStore.getState().remoteAvailability !== "available") return false
    let document: UnderleafDocument | null
    try { document = currentDocument() } catch { return false }
    if (!document) return false
    const body = JSON.stringify({
      ...document,
      clientVersion: useDocumentStore.getState().cloudVersion,
      mutationId: "m".repeat(36),
    })
    return new Blob([body]).size <= 60_000
  }, [currentDocument])

  useDocumentChangeFeed(editor, { currentDocument, isSaveInFlight: () => inFlightRef.current })

  const saveNow = useCallback(async (options: DocumentSaveOptions = {}): Promise<void> => {
    const state = useDocumentStore.getState()
    if (!state.id || state.id !== boundDocumentIdRef.current) return
    // The room saves on its own schedule; callers poll the acknowledged state.
    if (isLive()) { clearScheduledTimers(); await new Promise((resolve) => setTimeout(resolve, 200)); return }

    if (state.remoteAvailability !== "available") {
      clearScheduledTimers()
      state.setSaveStatus("conflict")
      return
    }

    const machine = syncMachine()
    const revision = state.globalRevision
    if (revision === state.savedRevision) {
      state.setSaveStatus("saved")
      transition({ type: "reset", dirtyRevision: revision, savedRevision: revision })
      if (options.manualSnapshot) {
        const document = currentDocument()
        if (document) captureSnapshot(document, "manual_save")
      }
      return
    }

    if (inFlightRef.current) {
      pendingManualSnapshotRef.current ||= options.manualSnapshot === true
      transition({ type: "schedule", keepalive: options.keepalive, flush: options.flush || options.keepalive })
      return
    }

    // A direct/manual save supersedes a pending retry timer. Offline edits
    // remain local and transition back to scheduled when `online` fires.
    if (machine.phase === "retrying" || machine.phase === "error" || machine.phase === "conflict") {
      if (retryTimerRef.current !== null) clearTimeout(retryTimerRef.current)
      retryTimerRef.current = null
      transition({ type: "schedule", keepalive: options.keepalive, flush: options.flush || options.keepalive })
    }
    if (isOffline() && !options.keepalive) {
      const offlineState = transition({ type: "failed", kind: "offline", message: "You are offline" })
      if (offlineState.phase === "offline") useDocumentStore.getState().setSaveStatus("error")
      return
    }

    clearScheduledTimers()
    const latestState = useDocumentStore.getState()
    const currentRevision = latestState.globalRevision
    const currentGeneration = ++saveGenerationRef.current
    if (lastDirtyRevisionRef.current !== currentRevision) {
      lastDirtyRevisionRef.current = currentRevision
      currentMutationIdRef.current = crypto.randomUUID()
      retryDocumentRef.current = null
    }
    const mutationId = currentMutationIdRef.current
    const captured = retryDocumentRef.current
    let document: UnderleafDocument | null
    try {
      document = captured?.revision === currentRevision ? captured.document : currentDocument()
    } catch (error) {
      transition({ type: "failed", kind: "fatal", message: messageFor(error), now: Date.now() })
      latestState.setSaveStatus("error")
      toast.error("The document could not be saved. Its live content is still available.")
      return
    }
    if (!document) return
    const clientVersion = captured?.revision === currentRevision ? captured.clientVersion : latestState.cloudVersion
    retryDocumentRef.current = { revision: currentRevision, document, clientVersion }

    transition({ type: "begin", revision: currentRevision, flush: options.flush || options.keepalive })
    inFlightRef.current = true
    latestState.setSaveStatus("saving")
    const captureStarted = typeof performance !== "undefined" ? performance.now() : 0
    const captureMs = captureStarted > 0 ? Math.round(performance.now() - captureStarted) : null
    markPerformance("underleaf.save-snapshot-captured", {
      captureMs,
      nodeCount: document.content.length,
      revision: currentRevision,
    })

    let remoteConflict: RemoteConflictSnapshot | undefined
    try {
      const result = await saveDocumentWithConflictRecovery({
        document,
        clientVersion,
        mutationId,
        keepalive: options.keepalive === true,
      })

      if (useDocumentStore.getState().id !== boundDocumentIdRef.current) return
      if (saveGenerationRef.current !== currentGeneration) {
        // Discard invalidates content acknowledgement, not the server's CAS
        // advance. Retain a completed version so subsequent live edits can save.
        const current = useDocumentStore.getState()
        if (result.version > (current.cloudVersion ?? 0)) current.setCloudVersion(result.version)
        return
      }

      const current = useDocumentStore.getState()
      current.setDocumentConflict(null)
      current.setCloudVersion(result.version)
      current.markSaved(currentRevision)
      retryDocumentRef.current = null
      const next = transition({ type: "succeeded", revision: currentRevision })
      if (next.phase === "clean" && useDocumentStore.getState().globalRevision === currentRevision) {
        useDocumentStore.getState().setSaveStatus("saved")
      } else if (useDocumentStore.getState().globalRevision !== currentRevision) {
        useDocumentStore.getState().setSaveStatus("idle")
      }
      if (current.remoteAvailability !== "available") { current.setSaveStatus("conflict"); return }

      logger.info("[document] save acknowledged", {
        mode: "put",
        version: result.version,
        changedNodeCount: document.content.length,
        reconciledConflict: result.reconciledConflict,
      })

      if (options.manualSnapshot || (pendingManualSnapshotRef.current && current.globalRevision === currentRevision)) {
        pendingManualSnapshotRef.current = false
        captureSnapshot(document, "manual_save")
      } else if (shouldCaptureAutoSnapshot()) {
        captureSnapshot(document, "auto_save")
      }
    } catch (error) {
      if (saveGenerationRef.current !== currentGeneration) return
      if (useDocumentStore.getState().id !== boundDocumentIdRef.current) return
      const kind = failureKind(error)
      if (kind === "conflict") {
        if (error instanceof Error && "remoteConflict" in error) {
          const candidate = (error as Error & { remoteConflict?: unknown }).remoteConflict
          if (candidate && typeof candidate === "object" && "document" in candidate && "version" in candidate) {
            remoteConflict = candidate as RemoteConflictSnapshot
          }
        }
        const state = useDocumentStore.getState()
        state.setDocumentConflict(createDocumentConflict({
          local: document,
          localRevision: currentRevision,
          expectedVersion: state.cloudVersion,
          ...(remoteConflict ? { remote: remoteConflict.document, remoteVersion: remoteConflict.version} : {}),
          source: "save",
        }))
        Analytics.saveConflict()
      }
      const next = transition({ type: "failed", kind, message: "Could not save the document. Please try again.", now: Date.now() })
      useDocumentStore.getState().setSaveStatus(kind === "conflict" ? "conflict" : "error")
      logger.warn("[document] autosave failed", {
        message: messageFor(error),
        status: error instanceof DocumentStorageError ? error.status : undefined,
        code: error instanceof DocumentStorageError ? error.code : undefined,
        phase: next.phase,
      })
      captureSentryExceptionDeferred(error instanceof Error ? error : new Error(String(error)), { context: "documentAutosave" })
      if (kind !== "conflict" && kind !== "offline" && Date.now() - lastToastAtRef.current > 10_000) {
        lastToastAtRef.current = Date.now()
        toast.error("Could not save the document. Please try again.")
      }
      if (next.phase === "retrying" && next.retryAt !== null) {
        const delay = Math.min(AUTOSAVE_RETRY_MAX_MS, Math.max(0, next.retryAt - Date.now()))
        retryTimerRef.current = setTimeout(() => {
          retryTimerRef.current = null
          const due = transition({ type: "retry-due", now: Date.now() })
          if (due.phase === "scheduled" || due.phase === "flushing") {
            scheduleSaveRef.current?.({ keepalive: due.flushRequested, flush: due.flushRequested, immediate: true })
          }
        }, delay)
      }
    } finally {
      inFlightRef.current = false
      if (useDocumentStore.getState().id === boundDocumentIdRef.current) {
        if (saveGenerationRef.current !== currentGeneration && useDocumentStore.getState().globalRevision !== useDocumentStore.getState().savedRevision) {
          transition({ type: "edit", revision: useDocumentStore.getState().globalRevision })
        }
        const after = syncMachine()
        if (after.phase === "scheduled" || after.phase === "flushing") {
          scheduleSaveRef.current?.({ keepalive: after.pendingKeepalive, flush: after.flushRequested })
        }
      }
    }
  }, [captureSnapshot, clearScheduledTimers, currentDocument, shouldCaptureAutoSnapshot, syncMachine, transition])

  const scheduleSave = useCallback((options: { keepalive?: boolean; flush?: boolean; immediate?: boolean } = {}) => {
    const state = useDocumentStore.getState()
    if (isLive()) { clearScheduledTimers(); return }
    if (state.remoteAvailability !== "available") { clearScheduledTimers(); return }
    if (!state.id || state.id !== boundDocumentIdRef.current || state.globalRevision === state.savedRevision) return
    const next = transition({ type: "schedule", keepalive: options.keepalive, flush: options.flush })
    if (options.immediate) {
      clearScheduledTimers()
      void saveNow({ keepalive: options.keepalive === true, flush: options.flush === true })
      return
    }
    if (options.keepalive || options.flush) {
      clearScheduledTimers()
      void saveNow({ keepalive: options.keepalive === true, flush: options.flush === true })
      return
    }
    if (next.phase === "offline" || next.phase === "retrying") return
    // Debounce the idle window while the max timer remains anchored to the
    // first edit in this burst.
    if (idleTimerRef.current !== null) clearTimeout(idleTimerRef.current)
    idleTimerRef.current = setTimeout(() => {
      idleTimerRef.current = null
      void saveNow()
    }, CLOUD_SYNC_IDLE_MS)
    if (maxTimerRef.current === null) {
      maxTimerRef.current = setTimeout(() => {
        maxTimerRef.current = null
        void saveNow()
      }, MAX_CLOUD_SYNC_INTERVAL_MS)
    }
  }, [clearScheduledTimers, saveNow, transition])
  scheduleSaveRef.current = scheduleSave

  const onValueChange = useCallback(() => {
    const state = useDocumentStore.getState()
    if (state.isApplyingRemote || state.id !== boundDocumentIdRef.current) return
    if (!firstInputReportedRef.current) {
      firstInputReportedRef.current = true
      markPerformance("underleaf.first-input")
    }
    state.touchContent()
    transition({ type: "edit", revision: useDocumentStore.getState().globalRevision })
    scheduleSaveRef.current?.()
  }, [transition])

  const discardPendingChanges = useCallback(() => {
    clearScheduledTimers()
    saveGenerationRef.current += 1
    retryDocumentRef.current = null
    pendingManualSnapshotRef.current = false
    const state = useDocumentStore.getState()
    const revision = state.globalRevision
    const documentId = state.id
    transition({ type: "discard", revision })
    queueMicrotask(() => {
      const current = useDocumentStore.getState()
      if (current.id === documentId) current.markSaved(revision)
    })
  }, [clearScheduledTimers, transition])

  useEffect(() => {
    scheduleSaveRef.current?.()
    let previous = useDocumentStore.getState()
    const unsubscribe = useDocumentStore.subscribe((state, prev) => {
      if (prev.remoteAvailability !== "available" && state.remoteAvailability === "available" && !state.documentConflict) {
        transition({ type: "edit", revision: state.globalRevision })
        scheduleSaveRef.current?.()
      }
      if (state.globalRevision !== prev.globalRevision && (
        state.title !== previous.title
        || state.publishing !== previous.publishing
        || state.variables !== previous.variables
      )) {
        transition({ type: "edit", revision: state.globalRevision })
        scheduleSaveRef.current?.()
      }
      previous = state
    })
    return unsubscribe
  }, [transition])

  const cancelScheduledSave = useCallback(() => {
    if (idleTimerRef.current !== null) clearTimeout(idleTimerRef.current)
    if (maxTimerRef.current !== null) clearTimeout(maxTimerRef.current)
    if (retryTimerRef.current !== null) clearTimeout(retryTimerRef.current)
    idleTimerRef.current = null
    maxTimerRef.current = null
    retryTimerRef.current = null
  }, [])

  const saveBarrier = useCallback(async (): Promise<{ success: boolean; version: number }> => {
    cancelScheduledSave()
    return awaitDocumentSaveBarrier(boundDocumentIdRef.current, saveNow)
  }, [cancelScheduledSave, saveNow])

  const flushBeforeSwitch = useCallback(async (): Promise<boolean> => {
    cancelScheduledSave()
    const state = useDocumentStore.getState()
    if (state.remoteAvailability !== "available" && state.globalRevision === state.savedRevision) return true
    // If another save was already in flight, saveNow intentionally leaves it
    // running. Wait for that old document to settle before its identity is
    // cleared by the loader.
    const barrier = await saveBarrier()
    return barrier.success
  }, [cancelScheduledSave, saveBarrier])

  useEffect(() => {
    const documentId = boundDocumentIdRef.current
    if (!documentId) return
    return registerDocumentSwitchFlush(documentId, flushBeforeSwitch, currentDocument)
  }, [currentDocument, flushBeforeSwitch])

  const pageLifecycle: DocumentPageLifecycleOptions = {
    hasPendingChanges: () => {
      const state = useDocumentStore.getState()
      // Edits reach a connected room immediately; it saves them after the page closes.
      if (state.liveMode === "live" && state.live.message !== "disconnected") return false
      return state.id === boundDocumentIdRef.current && state.globalRevision !== state.savedRevision
    },
    canUseKeepalive,
    cancelScheduledSave,
    flush: saveNow,
    isSaveInFlight: () => inFlightRef.current,
    onOnline: () => {
      const next = transition({ type: "online" })
      if (next.phase === "scheduled" || next.phase === "flushing") {
        scheduleSaveRef.current?.({ keepalive: next.flushRequested, flush: next.flushRequested })
      }
    },
  }

  return { onValueChange, saveNow, saveBarrier, discardPendingChanges, pageLifecycle }
}
