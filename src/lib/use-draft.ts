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
import { enqueueDraftSave } from "@/lib/draft-save-queue"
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

  function hasChanged(): boolean {
    return useDraftStore.getState().globalRevision !== lastGlobalRevisionRef.current
  }

  // Marks the current store revision as already-persisted so autosave,
  // visibilitychange, and beforeunload handlers skip no-op saves after
  // hydration or a successful save. Only call on success paths — after a
  // failed save the revision bump must remain so the next autosave retries
  // persistence. hasChanged() itself is a pure query and never syncs.
  function syncDirtyTracking(revision = useDraftStore.getState().globalRevision) {
    if (revision < lastGlobalRevisionRef.current) return
    lastGlobalRevisionRef.current = revision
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
        syncDirtyTracking()
      }

      if (requestedDraftId && fallbackTemplate) {
        // A template param means home.tsx created the id and navigated
        // WITHOUT saving so the editor is the single writer (no double-write,
        // no lost-update race). The template only initializes content when the
        // requested id is genuinely unclaimed: ?draft=<existing>&template=<t>
        // (a bookmark, shared link, or restored history entry) must never
        // clobber the saved draft, so probe storage first. The id is kept so
        // version history and the eventual row all live under it.
        let existing: Awaited<ReturnType<typeof storage.load>> = null
        let loadFailed = false
        try {
          existing = await storage.load(requestedDraftId)
        } catch (err) {
          // The id's existence is unknown — refuse to initialize from the
          // template over a possibly-saved draft; fall back to a fresh id.
          // The template param is kept: on reload it re-probes the fresh id
          // and, if storage has recovered, re-initializes from the template
          // so the user never loses the promised starting content.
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
          // The editor has settled on the persisted draft, so the one-shot
          // template param has served its purpose: strip it so a reload loads
          // the saved draft instead of re-probing storage (and, if the draft
          // is later deleted, falls back to a fresh id like any other dead
          // ?draft= instead of regenerating content from the template).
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
          const discardedPreviews = prepareDraftReplacement()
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
          releasePreviewUrls(discardedPreviews)
          const createdRevision = useDraftStore.getState().globalRevision
          try {
            await storage.save(requestedDraftId, newTitle, mergedOptions, defaultBlocks, newSelectedId, def.id, undefined, maxDrafts, getDefaultVariables())
            syncDirtyTracking(createdRevision)
            Analytics.draftCreated(def.id)
            if (!isDesktop()) {
              const metas = await storage.list().catch(() => [])
              useDraftStore.getState().setRecentDrafts(metas)
            }
            invalidateMetas()
            // Strip the one-shot template param so a reload loads the saved
            // draft instead of re-initializing from the template.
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
    s.setSaveStatus("saving")
    const storage = getStorage()
    const revision = s.globalRevision
    try {
      await enqueueDraftSave(s.draftId, () => storage.save(s.draftId, s.title, s.pdfOptions, s.blocks, s.selectedId, s.template, s.agentSessionId ?? undefined, maxDrafts, s.variables))
      syncDirtyTracking(revision)
    } catch (err) {
      useDraftStore.getState().setSaveStatus("error")
      const msg = err instanceof Error ? err.message : "Failed to save draft"
      logger.warn(`[useDraft] auto-save failed: ${err instanceof Error ? err.message : String(err)}`)
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "autoSaveUnhandled" })
      toast.error(msg)
      return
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
    s.setSaveStatus("saving")
    const storage = getStorage()
    const revision = s.globalRevision
    try {
      await enqueueDraftSave(s.draftId, () => storage.save(s.draftId, s.title, s.pdfOptions, s.blocks, s.selectedId, s.template, s.agentSessionId ?? undefined, maxDrafts, s.variables))
      syncDirtyTracking(revision)
    } catch (err) {
      useDraftStore.getState().setSaveStatus("error")
      const msg = err instanceof Error ? err.message : "Failed to auto-save"
      logger.warn(`[useDraft] auto-save failed: ${err instanceof Error ? err.message : String(err)}`)
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "autoSaveUnhandled" })
      toast.error(msg)
      return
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

  // Ordering is load-bearing: React runs effect cleanups in declaration order,
  // so on unmount this flush() runs before the schedule effect's cancel() below,
  // preserving pending auto-saves on SPA navigation. Do not reorder.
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

  useEffect(() => {
    const handleVisibility = () => {
      if (document.hidden) {
        const s = useDraftStore.getState()
        if (!hasChanged()) return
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
        const revision = s.globalRevision
        try {
          const hasLocalFiles = s.blocks.some((block) => block.type === "image" && Boolean((block.data as Record<string, unknown>).file))
          if (hasLocalFiles) {
            const storage = getStorage()
            void enqueueDraftSave(s.draftId, () => storage.save(s.draftId, s.title, s.pdfOptions, s.blocks, s.selectedId, s.template, s.agentSessionId ?? undefined, maxDrafts, s.variables)).then(() => {
              syncDirtyTracking(revision)
            }).catch((err) => {
              logger.warn(`[useDraft] visibility change save failed: ${err instanceof Error ? err.message : String(err)}`)
              captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "visibilityChangeSave" })
            })
            return
          }
          const payloadJson = JSON.stringify(payload)
          const keepalive = new Blob([payloadJson]).size <= 60_000
          void enqueueDraftSave(s.draftId, async () => {
            const res = await fetch(getApiUrl(`/api/drafts/${s.draftId}`), {
              method: "PUT",
              headers: apiHeaders(),
              body: payloadJson,
              keepalive,
            })
            if (res.ok) syncDirtyTracking(revision)
          }).catch((err) => {
            logger.warn(`[useDraft] visibility change save failed: ${err instanceof Error ? err.message : String(err)}`)
            captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "visibilityChangeSave" })
          })
        } catch (err) {
          logger.warn(`[useDraft] visibility change save failed: ${err instanceof Error ? err.message : String(err)}`)
          captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "visibilityChangeSave" })
        }
      }
    }
    document.addEventListener("visibilitychange", handleVisibility)
    return () => document.removeEventListener("visibilitychange", handleVisibility)
  }, [])

  useEffect(() => {
    if (!isLoaded) return
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      const s = useDraftStore.getState()
      if (!hasChanged()) return
      // Browsers cannot await asynchronous work during teardown. Ask for
      // confirmation while the queued keepalive-capable save is still
      // pending, instead of silently implying the latest revision is safe.
      event.preventDefault()
      event.returnValue = ""
      const revision = s.globalRevision
      const storage = getStorage()
      void enqueueDraftSave(s.draftId, () => storage.save(s.draftId, s.title, s.pdfOptions, s.blocks, s.selectedId, s.template, s.agentSessionId ?? undefined, maxDrafts, s.variables)).then(() => {
        syncDirtyTracking(revision)
      }).catch((err) => {
        logger.warn("[useDraft] beforeunload save failed", { error: err instanceof Error ? err.message : String(err) })
        captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "beforeunload_save" })
      })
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
    syncDirtyTracking(useDraftStore.getState().globalRevision)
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

      const createdRevision = useDraftStore.getState().globalRevision
      await storage.save(newDraftId, newTitle, mergedOptions, defaultBlocks, newSelectedId, tid, undefined, maxDrafts, getDefaultVariables())
      syncDirtyTracking(createdRevision)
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
    beginUndoTransaction,
    cancelUndoTransaction,
    saveStatus,
    saveNow,
    versions,
    loadVersions,
    restoreVersion,
  }
}
