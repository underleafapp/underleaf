import { useEffect, useRef } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { useDebouncedCallback } from "use-debounce"
import { genDraftId } from "@/lib/utils"
import { Analytics } from "@/lib/analytics"
import { logger } from "@/lib/client-logger"
import { captureSentryException } from "@/lib/sentry"
import { toast } from "sonner"
import { getDefaultVariables } from "@/types/block"
import type { TemplateDefinition } from "@/types/template"
import type { PdfOptions } from "@/lib/api"
import { defaultPdfOptions } from "@/lib/pdf-options"
import { getStorage } from "./storage-adapter"
import { isDesktop } from "./desktop-env"
import { getMarketplaceTemplate } from "./marketplace"
import type { DraftMeta, VersionSnapshot } from "./draft-storage"
import { getMaxDrafts, restoreBlocksFromSnapshot, apiHeaders } from "./draft-storage"
import { serializeBlocks } from "./block-serialization"
import { createDefaultBlocks, getTemplate, getStartingTemplate, isTemplateDefinition } from "./template-registry"
import { useDraftStore, type DraftSnapshot } from "./draft-store"
import { getApiUrl } from "@/lib/api-url"
import {
  blockPreviewUrls,
  registerRetainedPreviewSource,
  releasePreviewUrls,
} from "@/lib/image-preview-lifecycle"

const MAX_UNDO = 50

// The ?draft= param is the draft's identity across reloads: it must always
// point at the id the store actually settled on, or a reload probes a dead id
// and the draft (plus its version history) regenerates under a new key. The
// ?template= param is one-shot — once the editor has persisted the draft it is
// stripped so a reload loads the saved draft instead of re-initializing from
// the template. Only writes params that already exist: a bare /new visit has
// no search params and stays bare.
function syncDraftUrl(draftId: string, opts: { stripTemplate?: boolean } = {}): void {
  if (typeof window === "undefined") return
  const url = new URL(window.location.href)
  const hasDraft = url.searchParams.has("draft")
  const hasTemplate = url.searchParams.has("template")
  if (!hasDraft && !(opts.stripTemplate && hasTemplate)) return
  let changed = false
  if (hasDraft && url.searchParams.get("draft") !== draftId) {
    url.searchParams.set("draft", draftId)
    changed = true
  }
  if (opts.stripTemplate && hasTemplate) {
    url.searchParams.delete("template")
    changed = true
  }
  if (changed) window.history.replaceState(window.history.state, "", url)
}

export function useDraft(requestedDraftId?: string, plan: string = "anonymous", fallbackTemplate?: string) {
  const maxDrafts = getMaxDrafts(plan)
  const queryClient = useQueryClient()
  const invalidateMetas = () => { void queryClient.invalidateQueries({ queryKey: ["draft-metas"] }) }

  const isLoaded = useDraftStore((s) => s.isLoaded)
  const draftId = useDraftStore((s) => s.draftId)
  const template = useDraftStore((s) => s.template)
  const blocks = useDraftStore((s) => s.blocks)
  const selectedId = useDraftStore((s) => s.selectedId)
  const title = useDraftStore((s) => s.title)
  const pdfOptions = useDraftStore((s) => s.pdfOptions)
  const agentSessionId = useDraftStore((s) => s.agentSessionId)
  const variables = useDraftStore((s) => s.variables)
  const saveStatus = useDraftStore((s) => s.saveStatus)
  const versions = useDraftStore((s) => s.versions)
  const recentDrafts = useDraftStore((s) => s.recentDrafts)

  const setTemplate = useDraftStore((s) => s.setTemplate)
  const setBlocks = useDraftStore((s) => s.setBlocks)
  const setSelectedId = useDraftStore((s) => s.setSelectedId)
  const setTitle = useDraftStore((s) => s.setTitle)
  const setPdfOptions = useDraftStore((s) => s.setPdfOptions)
  const setAgentSessionId = useDraftStore((s) => s.setAgentSessionId)
  const setVariables = useDraftStore((s) => s.setVariables)

  const undoStack = useRef<DraftSnapshot[]>([])
  const redoStack = useRef<DraftSnapshot[]>([])
  const pendingUndoSnapshotRef = useRef<DraftSnapshot | null>(null)
  const activeUndoTransactionRef = useRef<DraftSnapshot | null>(null)
  const canUndo = useDraftStore((s) => s.canUndo)
  const canRedo = useDraftStore((s) => s.canRedo)
  const lastLoadedIdRef = useRef<string | null>(null)

  const retainedPreviewUrls = (): Set<string> => {
    const urls = blockPreviewUrls(useDraftStore.getState().blocks)
    for (const snapshot of [...undoStack.current, ...redoStack.current]) {
      for (const url of blockPreviewUrls(snapshot.blocks)) urls.add(url)
    }
    if (pendingUndoSnapshotRef.current) {
      for (const url of blockPreviewUrls(pendingUndoSnapshotRef.current.blocks)) urls.add(url)
    }
    if (activeUndoTransactionRef.current) {
      for (const url of blockPreviewUrls(activeUndoTransactionRef.current.blocks)) urls.add(url)
    }
    return urls
  }

  const releaseSnapshots = (snapshots: Iterable<DraftSnapshot | null>): void => {
    const candidates = new Set<string>()
    for (const snapshot of snapshots) {
      if (!snapshot) continue
      for (const url of blockPreviewUrls(snapshot.blocks)) candidates.add(url)
    }
    releasePreviewUrls(candidates)
  }

  const prepareDraftReplacement = (): Set<string> => {
    const candidates = retainedPreviewUrls()
    flushPendingUndo.cancel()
    pendingUndoSnapshotRef.current = null
    activeUndoTransactionRef.current = null
    undoStack.current = []
    redoStack.current = []
    useDraftStore.getState().setVersions([])
    updateUndoButtons()
    return candidates
  }

  useEffect(() => registerRetainedPreviewSource(retainedPreviewUrls), [])

  const updateUndoButtons = () => {
    useDraftStore.getState().setCanUndo(undoStack.current.length > 0)
    useDraftStore.getState().setCanRedo(redoStack.current.length > 0)
  }

  const lastGlobalRevisionRef = useRef(-1)
  const lastVersionTimeRef = useRef(0)
  const inFlightSaveRef = useRef(false)
  const pendingVisibilitySaveRef = useRef(false)
  const pendingBeforeUnloadSaveRef = useRef(false)

  function hasChanged(): boolean {
    return useDraftStore.getState().globalRevision !== lastGlobalRevisionRef.current
  }

  // Acknowledge only the revision whose data was actually persisted. If the
  // user edits again while a save is in flight, the newer revision must stay
  // dirty so the pending/next autosave cannot accidentally skip it.
  function syncDirtyTracking(revision = useDraftStore.getState().globalRevision) {
    lastGlobalRevisionRef.current = revision
  }

  // Persisted-revision bookkeeping for both dirty trackers: the local ref
  // guards the next autosave decision, and the store's savedRevision feeds
  // the document-health "unsaved changes" signal. Math.max ordering in
  // markSaved keeps a late-resolving stale save from regressing state.
  function acknowledgePersisted(revision?: number) {
    syncDirtyTracking(revision ?? useDraftStore.getState().globalRevision)
    useDraftStore.getState().markSaved(revision)
  }

  useEffect(() => {
    if (requestedDraftId === lastLoadedIdRef.current && (requestedDraftId || lastLoadedIdRef.current)) {
      return
    }
    ;(async () => {
      const storage = getStorage()
      const cachedMetas = queryClient.getQueryState<DraftMeta[]>(["draft-metas"])
      const cacheIsFresh = cachedMetas?.dataUpdatedAt != null && Date.now() - cachedMetas.dataUpdatedAt < 30_000
      if (cacheIsFresh && cachedMetas.data) {
        useDraftStore.getState().setRecentDrafts(cachedMetas.data)
      } else {
        storage.list()
          .then((metas) => useDraftStore.getState().setRecentDrafts(metas))
          .catch((err) => {
            logger.warn("[useDraft] Failed to list drafts", { error: err instanceof Error ? err.message : String(err) })
            captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "storage.list" })
          })
      }

      const hydrateDraft = (draft: NonNullable<Awaited<ReturnType<typeof storage.load>>>) => {
        const discardedPreviews = prepareDraftReplacement()
        lastLoadedIdRef.current = draft.id
        useDraftStore.getState().replaceDraftState({
          draftId: draft.id,
          title: draft.title,
          template: draft.template || "blank",
          blocks: draft.blocks,
          selectedId: draft.selectedId ?? draft.blocks[0]?.id ?? null,
          pdfOptions: draft.pdfOptions,
          variables: draft.variables || getDefaultVariables(),
          agentSessionId: null,
        })
        releasePreviewUrls(discardedPreviews)
        acknowledgePersisted()
      }

      if (requestedDraftId && fallbackTemplate) {
        let existing: Awaited<ReturnType<typeof storage.load>> = null
        let loadFailed = false
        try {
          existing = await storage.load(requestedDraftId)
        } catch (err) {
          loadFailed = true
          const msg = err instanceof Error ? err.message : "Failed to load drafts"
          toast.error(msg)
          const newId = genDraftId()
          lastLoadedIdRef.current = newId
          useDraftStore.getState().setDraftId(newId)
          syncDraftUrl(newId)
        }
        if (existing) {
          hydrateDraft(existing)
          syncDraftUrl(requestedDraftId, { stripTemplate: true })
        } else if (!loadFailed) {
          // Marketplace templates aren't in the built-in registry: resolve
          // them by id so their blocks (and their id in the draft's template
          // field, which powers usage tracking) survive the navigation.
          let def = getStartingTemplate(fallbackTemplate)
          if (fallbackTemplate.startsWith("market-")) {
            try {
              const resolved = await getMarketplaceTemplate(fallbackTemplate)
              def = resolved.template
            } catch (err) {
              logger.warn(`[useDraft] marketplace template resolution failed: ${err instanceof Error ? err.message : String(err)}`)
              toast.error("Failed to load marketplace template")
            }
          }
          const defaultBlocks = createDefaultBlocks(def)
          const newSelectedId = defaultBlocks[0]?.id ?? null
          const mergedOptions = def.pdfDefaults
            ? { ...defaultPdfOptions, ...def.pdfDefaults }
            : defaultPdfOptions
          const newTitle = def.id === "blank" ? "Untitled Document" : def.name
          prepareDraftReplacement()
          lastLoadedIdRef.current = requestedDraftId
          useDraftStore.getState().replaceDraftState({
            draftId: requestedDraftId,
            title: newTitle,
            template: def.id,
            blocks: defaultBlocks,
            selectedId: newSelectedId,
            pdfOptions: mergedOptions,
            variables: getDefaultVariables(),
            agentSessionId: null,
          })
          const revision = useDraftStore.getState().globalRevision
          try {
            await storage.save(requestedDraftId, newTitle, mergedOptions, defaultBlocks, newSelectedId, def.id, undefined, maxDrafts, getDefaultVariables())
            acknowledgePersisted(revision)
            Analytics.draftCreated(def.id)
            if (!isDesktop()) {
              const metas = await storage.list().catch(() => [])
              useDraftStore.getState().setRecentDrafts(metas)
            }
            invalidateMetas()
            syncDraftUrl(requestedDraftId, { stripTemplate: true })
          } catch (err) {
            const msg = err instanceof Error ? err.message : "Failed to create document"
            logger.warn(`[useDraft] template draft creation failed: ${msg}`)
            captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "createDraftFromTemplate" })
            toast.error(msg)
          }
        }
      } else {
        try {
          const draft = requestedDraftId ? await storage.load(requestedDraftId) : null
          if (draft) {
            hydrateDraft(draft)
          } else {
            const newId = genDraftId()
            lastLoadedIdRef.current = newId
            useDraftStore.getState().setDraftId(newId)
            syncDraftUrl(newId)
          }
        } catch (err: any) {
          const msg = err?.message || "Failed to load drafts"
          toast.error(msg)
          const newId = genDraftId()
          lastLoadedIdRef.current = newId
          useDraftStore.getState().setDraftId(newId)
          syncDraftUrl(newId)
        }
      }
      useDraftStore.getState().setIsLoaded(true)
    })()
  }, [requestedDraftId, fallbackTemplate])

  const saveNow = async (force = false) => {
    const s = useDraftStore.getState()
    if (!hasChanged() && !force) {
      s.setSaveStatus("saved")
      return
    }
    const revision = s.globalRevision
    s.setSaveStatus("saving")
    const storage = getStorage()
    inFlightSaveRef.current = true
    try {
      await storage.save(s.draftId, s.title, s.pdfOptions, s.blocks, s.selectedId, s.template, s.agentSessionId ?? undefined, maxDrafts, s.variables)
      acknowledgePersisted(revision)
    } catch (err) {
      useDraftStore.getState().setSaveStatus("error")
      const msg = err instanceof Error ? err.message : "Failed to save draft"
      logger.warn(`[useDraft] auto-save failed: ${err instanceof Error ? err.message : String(err)}`)
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "autoSaveUnhandled" })
      toast.error(msg)
      return
    } finally {
      inFlightSaveRef.current = false
      flushQueuedPageHideSaves()
    }
    try {
      await storage.saveVersionSnapshot(s.draftId, s.title, s.blocks, s.selectedId, s.pdfOptions, s.variables, { type: "manual_save" })
    } catch (err) {
      logger.warn(`[useDraft] version snapshot failed: ${err instanceof Error ? err.message : String(err)}`)
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "autoSaveVersionSnapshot" })
    }
    useDraftStore.getState().setSaveStatus("saved")
  }

  const debouncedAutosave = useDebouncedCallback(async () => {
    const s = useDraftStore.getState()
    if (!hasChanged()) {
      s.setSaveStatus("idle")
      return
    }
    const revision = s.globalRevision
    s.setSaveStatus("saving")
    const storage = getStorage()
    inFlightSaveRef.current = true
    try {
      await storage.save(s.draftId, s.title, s.pdfOptions, s.blocks, s.selectedId, s.template, s.agentSessionId ?? undefined, maxDrafts, s.variables)
      acknowledgePersisted(revision)
    } catch (err) {
      useDraftStore.getState().setSaveStatus("error")
      const msg = err instanceof Error ? err.message : "Failed to auto-save"
      logger.warn(`[useDraft] auto-save failed: ${err instanceof Error ? err.message : String(err)}`)
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "autoSaveUnhandled" })
      toast.error(msg)
      return
    } finally {
      inFlightSaveRef.current = false
      flushQueuedPageHideSaves()
    }
    const now = Date.now()
    if (now - lastVersionTimeRef.current > 30000) {
      try {
        await storage.saveVersionSnapshot(s.draftId, s.title, s.blocks, s.selectedId, s.pdfOptions, s.variables, { type: "auto_save" })
        lastVersionTimeRef.current = now
      } catch (err) {
        logger.warn(`[useDraft] version snapshot failed: ${err instanceof Error ? err.message : String(err)}`)
        captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "autoSaveVersionSnapshot" })
      }
    }
    useDraftStore.getState().setSaveStatus("saved")
  }, 1500)

  useEffect(() => {
    return () => {
      void debouncedAutosave.flush()
    }
  }, [debouncedAutosave])

  useEffect(() => {
    if (!isLoaded) return
    debouncedAutosave()
    return () => debouncedAutosave.cancel()
  }, [blocks, title, selectedId, pdfOptions, template, agentSessionId, variables, isLoaded, debouncedAutosave])

  useEffect(() => {
    if (saveStatus === "saved") {
      const timer = setTimeout(() => useDraftStore.getState().setSaveStatus("idle"), 3000)
      return () => clearTimeout(timer)
    }
  }, [saveStatus])

  // Best-effort save when the tab is hidden. Reads fresh state at execution
  // time so a queued invocation always persists the latest revision.
  const runVisibilitySave = () => {
    const s = useDraftStore.getState()
    if (!hasChanged()) return
    const revision = s.globalRevision
    const payload = {
      title: s.title,
      pdfOptions: s.pdfOptions,
      blocks: serializeBlocks(s.blocks),
      selectedId: s.selectedId,
      template: s.template,
      agentSessionId: s.agentSessionId,
      variables: s.variables,
      updatedAt: Date.now(),
    }
    try {
      const hasLocalFiles = s.blocks.some((block) => block.type === "image" && Boolean((block.data as Record<string, unknown>).file))
      if (hasLocalFiles) {
        const storage = getStorage()
        storage.save(s.draftId, s.title, s.pdfOptions, s.blocks, s.selectedId, s.template, s.agentSessionId ?? undefined, maxDrafts, s.variables).then(() => {
          acknowledgePersisted(revision)
        }).catch((err) => {
          logger.warn(`[useDraft] visibility change save failed: ${err instanceof Error ? err.message : String(err)}`)
          captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "visibilityChangeSave" })
        })
        return
      }
      const payloadJson = JSON.stringify(payload)
      const keepalive = new Blob([payloadJson]).size <= 60_000
      fetch(getApiUrl(`/api/drafts/${s.draftId}`), {
        method: "PUT",
        headers: apiHeaders(),
        body: payloadJson,
        keepalive,
      }).then((res) => {
        if (res.ok) acknowledgePersisted(revision)
      }).catch((err) => {
        logger.warn(`[useDraft] visibility change save failed: ${err instanceof Error ? err.message : String(err)}`)
        captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "visibilityChangeSave" })
      })
    } catch (err) {
      logger.warn(`[useDraft] visibility change save failed: ${err instanceof Error ? err.message : String(err)}`)
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "visibilityChangeSave" })
    }
  }

  const runBeforeUnloadSave = () => {
    const s = useDraftStore.getState()
    if (!hasChanged()) return
    const revision = s.globalRevision
    const storage = getStorage()
    storage.save(s.draftId, s.title, s.pdfOptions, s.blocks, s.selectedId, s.template, s.agentSessionId ?? undefined, maxDrafts, s.variables).then(() => {
      acknowledgePersisted(revision)
    }).catch((err) => {
      logger.warn("[useDraft] beforeunload save failed", { error: err instanceof Error ? err.message : String(err) })
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "beforeunload_save" })
    })
  }

  // A page-hide save must never run concurrently with an in-flight draft
  // save: it would race the same revision out of order. Queue it and fire
  // once the in-flight save settles, persisting the then-latest state.
  const flushQueuedPageHideSaves = () => {
    if (inFlightSaveRef.current) return
    if (pendingVisibilitySaveRef.current) {
      pendingVisibilitySaveRef.current = false
      if (document.hidden) runVisibilitySave()
    }
    if (pendingBeforeUnloadSaveRef.current) {
      pendingBeforeUnloadSaveRef.current = false
      runBeforeUnloadSave()
    }
  }

  useEffect(() => {
    const handleVisibility = () => {
      if (!document.hidden) return
      if (!hasChanged()) return
      if (inFlightSaveRef.current) {
        pendingVisibilitySaveRef.current = true
        return
      }
      runVisibilitySave()
    }
    document.addEventListener("visibilitychange", handleVisibility)
    return () => document.removeEventListener("visibilitychange", handleVisibility)
  }, [])

  useEffect(() => {
    if (!isLoaded) return
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!hasChanged()) return
      event.preventDefault()
      event.returnValue = ""
      if (inFlightSaveRef.current) {
        pendingBeforeUnloadSaveRef.current = true
        return
      }
      runBeforeUnloadSave()
    }
    window.addEventListener("beforeunload", handleBeforeUnload)
    return () => window.removeEventListener("beforeunload", handleBeforeUnload)
  }, [isLoaded])

  const flushPendingUndo = useDebouncedCallback(() => {
    if (pendingUndoSnapshotRef.current) {
      undoStack.current.push(pendingUndoSnapshotRef.current)
      if (undoStack.current.length > MAX_UNDO) {
        releaseSnapshots([undoStack.current.shift() ?? null])
      }
      pendingUndoSnapshotRef.current = null
      updateUndoButtons()
    }
  }, 2000)

  const pushUndo = () => {
    flushPendingUndo.cancel()
    const pendingSnapshot = pendingUndoSnapshotRef.current
    pendingUndoSnapshotRef.current = null
    const s = useDraftStore.getState()
    // A discrete action immediately after typing belongs to the same user
    // transaction. Preserve the pre-typing snapshot instead of abandoning it,
    // otherwise the typing burst becomes impossible to undo.
    undoStack.current.push(activeUndoTransactionRef.current ?? pendingSnapshot ?? s.captureSnapshot())
    activeUndoTransactionRef.current = null
    if (undoStack.current.length > MAX_UNDO) {
      releaseSnapshots([undoStack.current.shift() ?? null])
    }
    const discardedRedo = redoStack.current
    redoStack.current = []
    releaseSnapshots(discardedRedo)
    updateUndoButtons()
  }

  const clearPendingUndo = () => {
    flushPendingUndo.cancel()
    const abandonedPending = pendingUndoSnapshotRef.current
    const abandonedTransaction = activeUndoTransactionRef.current
    pendingUndoSnapshotRef.current = null
    activeUndoTransactionRef.current = null
    releaseSnapshots([abandonedPending, abandonedTransaction])
  }

  const beginUndoTransaction = () => {
    if (activeUndoTransactionRef.current) return
    flushPendingUndo.cancel()
    if (pendingUndoSnapshotRef.current) {
      undoStack.current.push(pendingUndoSnapshotRef.current)
      pendingUndoSnapshotRef.current = null
      if (undoStack.current.length > MAX_UNDO) {
        releaseSnapshots([undoStack.current.shift() ?? null])
      }
    }
    activeUndoTransactionRef.current = useDraftStore.getState().captureSnapshot()
    updateUndoButtons()
  }

  const cancelUndoTransaction = () => {
    const snapshot = activeUndoTransactionRef.current
    if (!snapshot) return
    activeUndoTransactionRef.current = null
    undoStack.current.push(snapshot)
    if (undoStack.current.length > MAX_UNDO) {
      releaseSnapshots([undoStack.current.shift() ?? null])
    }
    const discardedRedo = redoStack.current
    redoStack.current = []
    releaseSnapshots(discardedRedo)
    updateUndoButtons()
  }

  const pushUndoDebounced = () => {
    if (activeUndoTransactionRef.current) {
      if (redoStack.current.length > 0) {
        const discardedRedo = redoStack.current
        redoStack.current = []
        releaseSnapshots(discardedRedo)
        updateUndoButtons()
      }
      return
    }
    if (!pendingUndoSnapshotRef.current) {
      const s = useDraftStore.getState()
      pendingUndoSnapshotRef.current = s.captureSnapshot()
    }
    flushPendingUndo()
    if (redoStack.current.length > 0) {
      const discardedRedo = redoStack.current
      redoStack.current = []
      releaseSnapshots(discardedRedo)
      updateUndoButtons()
    }
  }

  // End the current typing burst without creating a new history entry. This
  // is used when focus moves between block editors so edits in two different
  // blocks never collapse into a single undo step.
  const finalizeUndoGroup = () => {
    void flushPendingUndo.flush()
  }

  useEffect(() => {
    return () => {
      flushPendingUndo.cancel()
    }
  }, [flushPendingUndo])

  const undo = () => {
    const openTransaction = activeUndoTransactionRef.current
    activeUndoTransactionRef.current = null
    if (openTransaction || pendingUndoSnapshotRef.current) {
      undoStack.current.push(openTransaction ?? pendingUndoSnapshotRef.current!)
      if (undoStack.current.length > MAX_UNDO) {
        releaseSnapshots([undoStack.current.shift() ?? null])
      }
      pendingUndoSnapshotRef.current = null
      flushPendingUndo.cancel()
    }
    const snapshot = undoStack.current.pop()
    if (!snapshot) {
      updateUndoButtons()
      return
    }
    const s = useDraftStore.getState()
    redoStack.current.push(s.captureSnapshot())
    s.replaceDraftState(snapshot)
    updateUndoButtons()
    Analytics.undo()
  }

  const redo = () => {
    const snapshot = redoStack.current.pop()
    if (!snapshot) return
    const s = useDraftStore.getState()
    undoStack.current.push(s.captureSnapshot())
    s.replaceDraftState(snapshot)
    updateUndoButtons()
    Analytics.redo()
  }

  const loadVersions = async () => {
    const s = useDraftStore.getState()
    if (!s.draftId) return
    const originatingDraftId = s.draftId
    s.setVersions([])
    const storage = getStorage()
    const snaps = await storage.getVersionSnapshots(originatingDraftId).catch(() => [])
    const current = useDraftStore.getState()
    if (current.draftId === originatingDraftId) current.setVersions(snaps)
  }

  const restoreVersion = async (snapshot: VersionSnapshot) => {
    const restoredBlocks = await restoreBlocksFromSnapshot(snapshot)
    pushUndo()
    useDraftStore.getState().replaceDraftState({
      blocks: restoredBlocks,
      title: snapshot.data.title,
      selectedId: snapshot.data.selectedId,
      pdfOptions: snapshot.data.pdfOptions as PdfOptions,
      variables: snapshot.data.variables || getDefaultVariables(),
    })
  }

  const switchDraft = async (id: string) => {
    const storage = getStorage()
    let draft: Awaited<ReturnType<typeof storage.load>>
    try {
      draft = await storage.load(id)
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to open draft"
      toast.error(msg)
      logger.warn(`[useDraft] switchDraft load failed: ${msg}`)
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "switchDraft" })
      return
    }
    if (!draft) return
    const discardedPreviews = prepareDraftReplacement()
    lastLoadedIdRef.current = draft.id
    useDraftStore.getState().replaceDraftState({
      draftId: draft.id,
      title: draft.title,
      template: draft.template || "blank",
      blocks: draft.blocks,
      selectedId: draft.selectedId ?? draft.blocks[0]?.id ?? null,
      pdfOptions: draft.pdfOptions,
      variables: draft.variables || getDefaultVariables(),
      agentSessionId: draft.agentSessionId ?? null,
    })
    releasePreviewUrls(discardedPreviews)
    acknowledgePersisted(useDraftStore.getState().globalRevision)
    const metas = await storage.list().catch(() => [])
    useDraftStore.getState().setRecentDrafts(metas)
    Analytics.draftSwitched()
    invalidateMetas()
  }

  const createNewDraft = async (templateOrId?: string | TemplateDefinition) => {
    try {
      const def: TemplateDefinition = !templateOrId
        ? getStartingTemplate()
        : typeof templateOrId === "object"
          ? isTemplateDefinition(templateOrId)
            ? templateOrId
            : getStartingTemplate()
          : getTemplate(templateOrId)
      const tid = def.id
      const newDraftId = genDraftId()
      const storage = getStorage()
      const cachedMetas = queryClient.getQueryData<DraftMeta[]>(["draft-metas"])
      const existing = cachedMetas ?? (await storage.list().catch(() => []))
      const maxNumber = existing.reduce((max, meta) => {
        const match = typeof meta.title === "string" ? meta.title.match(/^Document (\d+)$/) : null
        return match ? Math.max(max, parseInt(match[1], 10)) : max
      }, 0)
      const newTitle = `Document ${maxNumber + 1}`
      const defaultBlocks = createDefaultBlocks(def)
      const newSelectedId = defaultBlocks[0]?.id ?? null
      const mergedOptions = def.pdfDefaults
        ? { ...defaultPdfOptions, ...def.pdfDefaults }
        : defaultPdfOptions

      const discardedPreviews = prepareDraftReplacement()
      lastLoadedIdRef.current = newDraftId
      useDraftStore.getState().replaceDraftState({
        draftId: newDraftId,
        title: newTitle,
        template: tid,
        blocks: defaultBlocks,
        selectedId: newSelectedId,
        pdfOptions: mergedOptions,
        variables: getDefaultVariables(),
        agentSessionId: null,
      })
      releasePreviewUrls(discardedPreviews)

      const revision = useDraftStore.getState().globalRevision
      await storage.save(newDraftId, newTitle, mergedOptions, defaultBlocks, newSelectedId, tid, undefined, maxDrafts, getDefaultVariables())
      acknowledgePersisted(revision)
      Analytics.draftCreated(tid)

      if (!isDesktop()) {
        const metas = await storage.list().catch(() => [])
        useDraftStore.getState().setRecentDrafts(metas)
      }
      invalidateMetas()
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to create document"
      logger.warn(`[useDraft] createNewDraft failed: ${msg}`)
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "createNewDraft" })
      toast.error(msg)
    }
  }

  const deleteDraft = async (id: string) => {
    const storage = getStorage()
    try {
      await storage.delete(id)
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to delete draft"
      toast.error(msg)
      logger.warn(`[useDraft] deleteDraft failed: ${msg}`)
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "deleteDraft" })
      return
    }
    Analytics.draftDeleted()

    if (id === useDraftStore.getState().draftId) {
      clearPendingUndo()
      undoStack.current = []
      redoStack.current = []
      updateUndoButtons()

      const metas = await storage.list().catch(() => [])
      useDraftStore.getState().setRecentDrafts(metas)

      if (metas.length > 0) {
        await switchDraft(metas[0].id)
      } else {
        await createNewDraft()
      }
      invalidateMetas()
    } else {
      const metas = await storage.list().catch(() => [])
      useDraftStore.getState().setRecentDrafts(metas)
      invalidateMetas()
    }
  }

  return {
    isLoaded,
    draftId,
    template,
    setTemplate,
    blocks,
    setBlocks,
    selectedId,
    setSelectedId,
    title,
    setTitle,
    pdfOptions,
    setPdfOptions,
    variables,
    setVariables,
    agentSessionId,
    setAgentSessionId,
    recentDrafts,
    switchDraft,
    createNewDraft,
    deleteDraft,
    undo,
    redo,
    canUndo,
    canRedo,
    pushUndo,
    pushUndoDebounced,
    finalizeUndoGroup,
    beginUndoTransaction,
    cancelUndoTransaction,
    saveStatus,
    saveNow,
    versions,
    loadVersions,
    restoreVersion,
  }
}
