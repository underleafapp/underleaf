import { useEffect, useRef } from "react"
import { genDraftId } from "@/lib/utils"
import { Analytics } from "@/lib/analytics"
import { toast } from "sonner"
import type { Block } from "@/types/block"
import { getDefaultVariables } from "@/types/block"
import type { TemplateDefinition } from "@/types/template"
import type { PdfOptions } from "@/lib/api"
import { defaultPdfOptions } from "@/lib/api"
import { getStorage, isTauriEnv } from "./storage-adapter"
import type { VersionSnapshot } from "./draft-storage"
import { getMaxDrafts, restoreBlocksFromSnapshot } from "./draft-storage"
import { createDefaultBlocks, getTemplate } from "./template-registry"
import { useDraftStore, type DraftSnapshot } from "./draft-store"
import { getApiUrl } from "@/lib/api-url"

const MAX_UNDO = 50

export function useDraft(requestedDraftId?: string, plan: string = "anonymous") {
  const maxDrafts = getMaxDrafts(plan)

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
  const undoDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const canUndo = useDraftStore((s) => s.canUndo)
  const canRedo = useDraftStore((s) => s.canRedo)
  const lastLoadedIdRef = useRef<string | null>(null)

  const updateUndoButtons = () => {
    useDraftStore.getState().setCanUndo(undoStack.current.length > 0)
    useDraftStore.getState().setCanRedo(redoStack.current.length > 0)
  }

  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const lastSaveHashRef = useRef<string | null>(null)

  function computeHash(blocks: Block[], title: string, selectedId: string | null, pdfOptions: PdfOptions, template: string): string {
    const blocksData = blocks.map((b) => {
      const data = { ...b.data, file: undefined, preview: undefined }
      if (b.type === "image") {
        return { id: b.id, type: b.type, data: { ...data, imageUrl: (b.data as Record<string, unknown>).imageUrl ?? null } }
      }
      return { id: b.id, type: b.type, data }
    })
    return JSON.stringify({ blocks: blocksData, title, selectedId, pdfOptions: { ...pdfOptions }, template })
  }

  function hasChanged(blocks: Block[], title: string, selectedId: string | null, pdfOptions: PdfOptions, template: string): boolean {
    const hash = computeHash(blocks, title, selectedId, pdfOptions, template)
    if (hash === lastSaveHashRef.current) return false
    lastSaveHashRef.current = hash
    return true
  }

  useEffect(() => {
    if (requestedDraftId === lastLoadedIdRef.current && (requestedDraftId || lastLoadedIdRef.current)) {
      return
    }
    ;(async () => {
      const storage = getStorage()
      try {
        const draft = requestedDraftId ? await storage.load(requestedDraftId) : null
        if (draft) {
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
        } else {
          const newId = genDraftId()
          lastLoadedIdRef.current = newId
          useDraftStore.getState().setDraftId(newId)
        }
      } catch (err: any) {
        const msg = err?.message || "Failed to load drafts"
        toast.error(msg)
        const newId = genDraftId()
        lastLoadedIdRef.current = newId
        useDraftStore.getState().setDraftId(newId)
      }
      try {
        const metas = await storage.list()
        useDraftStore.getState().setRecentDrafts(metas)
      } catch {
      }
      useDraftStore.getState().setIsLoaded(true)
    })()
  }, [requestedDraftId])

  const saveNow = async () => {
    const s = useDraftStore.getState()
    if (!hasChanged(s.blocks, s.title, s.selectedId, s.pdfOptions, s.template)) {
      s.setSaveStatus("saved")
      return
    }
    s.setSaveStatus("saving")
    const storage = getStorage()
    try {
      await storage.save(s.draftId, s.title, s.pdfOptions, s.blocks, s.selectedId, s.template, s.agentSessionId ?? undefined, maxDrafts, s.variables)
      await storage.saveVersionSnapshot(s.draftId, s.title, s.blocks, s.selectedId, s.pdfOptions, s.variables, { type: "manual_save" })
      useDraftStore.getState().setSaveStatus("saved")
      return
    } catch (err) {
      useDraftStore.getState().setSaveStatus("error")
      const msg = err instanceof Error ? err.message : "Failed to save draft"
      toast.error(msg)
    }
  }

  const lastVersionTimeRef = useRef(0)

  useEffect(() => {
    if (!isLoaded) return
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current)
    saveTimeoutRef.current = setTimeout(() => {
      const s = useDraftStore.getState()
      if (!hasChanged(s.blocks, s.title, s.selectedId, s.pdfOptions, s.template)) {
        s.setSaveStatus("idle")
        return
      }
      s.setSaveStatus("saving")
      const imgBlocks = s.blocks.filter(b => b.type === "image")
      for (const b of imgBlocks) {
        const d = b.data as Record<string, unknown>
        console.warn(`[useDraft] auto-save — image ${b.id}: file=${typeof d.file}, imageUrl=${d.imageUrl as string}`)
      }
      console.warn(`[useDraft] auto-save firing — ${s.blocks.length} block(s), ${imgBlocks.length} image(s)`)
      ;(async () => {
        const storage = getStorage()
        try {
          await storage.save(s.draftId, s.title, s.pdfOptions, s.blocks, s.selectedId, s.template, s.agentSessionId ?? undefined, maxDrafts, s.variables)
          const now = Date.now()
          if (now - lastVersionTimeRef.current > 30000) {
            lastVersionTimeRef.current = now
            await storage.saveVersionSnapshot(s.draftId, s.title, s.blocks, s.selectedId, s.pdfOptions, s.variables, { type: "auto_save" })
          }
          useDraftStore.getState().setSaveStatus("saved")
          return
        } catch (err) {
          useDraftStore.getState().setSaveStatus("error")
          const msg = err instanceof Error ? err.message : "Failed to auto-save"
          toast.error(msg)
        }
      })().catch((err) => {
        console.warn("[useDraft] auto-save unhandled rejection:", err)
      })
    }, 1500)
    return () => { if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current) }
  }, [blocks, title, selectedId, pdfOptions, template, agentSessionId, isLoaded])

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
        if (!hasChanged(s.blocks, s.title, s.selectedId, s.pdfOptions, s.template)) return
        const payload = {
          title: s.title,
          pdfOptions: s.pdfOptions,
          blocks: s.blocks.map((b) => {
            if (b.type === "image") {
              const { file, preview, ...rest } = b.data as Record<string, unknown> & { file: File | null; preview: string }
              return { id: b.id, type: b.type, name: b.name, data: rest }
            }
            return { id: b.id, type: b.type, name: b.name, data: { ...b.data as Record<string, unknown> } }
          }),
          selectedId: s.selectedId,
          updatedAt: Date.now(),
        }
        try {
          navigator.sendBeacon(
            getApiUrl(`/api/drafts/${s.draftId}`),
            new Blob([JSON.stringify(payload)], { type: "application/json" }),
          )
        } catch (err) {
          console.warn("[useDraft] visibility change beacon failed:", err)
        }
      }
    }
    document.addEventListener("visibilitychange", handleVisibility)
    return () => document.removeEventListener("visibilitychange", handleVisibility)
  }, [])

  useEffect(() => {
    if (!isLoaded) return
    const handleBeforeUnload = () => {
      const s = useDraftStore.getState()
      if (!hasChanged(s.blocks, s.title, s.selectedId, s.pdfOptions, s.template)) return
      console.warn("[useDraft] beforeunload — sending keepalive save")
      const storage = getStorage()
      storage.save(s.draftId, s.title, s.pdfOptions, s.blocks, s.selectedId, s.template, s.agentSessionId ?? undefined, maxDrafts, s.variables).catch(() => {})
    }
    window.addEventListener("beforeunload", handleBeforeUnload)
    return () => window.removeEventListener("beforeunload", handleBeforeUnload)
  }, [isLoaded])

  const pushUndo = () => {
    const s = useDraftStore.getState()
    undoStack.current.push(s.captureSnapshot())
    if (undoStack.current.length > MAX_UNDO) {
      undoStack.current.shift()
    }
    redoStack.current = []
    updateUndoButtons()
  }

  const pushUndoDebounced = () => {
    if (undoDebounceRef.current) clearTimeout(undoDebounceRef.current)
    undoDebounceRef.current = setTimeout(() => {
      pushUndo()
    }, 2000)
  }

  useEffect(() => {
    return () => {
      if (undoDebounceRef.current) clearTimeout(undoDebounceRef.current)
    }
  }, [])

  const undo = () => {
    const snapshot = undoStack.current.pop()
    if (!snapshot) return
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
    const storage = getStorage()
    const snaps = await storage.getVersionSnapshots(s.draftId)
    s.setVersions(snaps)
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
    const draft = await storage.load(id)
    if (!draft) return
    undoStack.current = []
    redoStack.current = []
    updateUndoButtons()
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
    const metas = await storage.list()
    useDraftStore.getState().setRecentDrafts(metas)
    Analytics.draftSwitched()
  }

  const createNewDraft = async (templateOrId?: string | TemplateDefinition) => {
    const def: TemplateDefinition = !templateOrId
      ? getTemplate("blank")
      : typeof templateOrId === "object"
        ? templateOrId
        : getTemplate(templateOrId)
    const tid = typeof templateOrId === "object" ? templateOrId.id : templateOrId || "blank"
    undoStack.current = []
    redoStack.current = []
    updateUndoButtons()
    const newDraftId = genDraftId()
    const storage = getStorage()
    const existing = await storage.list()
    const maxNumber = existing.reduce((max, meta) => {
      const match = meta.title.match(/^Document (\d+)$/)
      return match ? Math.max(max, parseInt(match[1], 10)) : max
    }, 0)
    const newTitle = `Document ${maxNumber + 1}`
    const defaultBlocks = createDefaultBlocks(def)
    const newSelectedId = defaultBlocks[0]?.id ?? null
    const mergedOptions = def.pdfDefaults
      ? { ...defaultPdfOptions, ...def.pdfDefaults }
      : defaultPdfOptions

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

    await storage.save(newDraftId, newTitle, mergedOptions, defaultBlocks, newSelectedId, tid, undefined, maxDrafts, getDefaultVariables())
    Analytics.draftCreated(tid)

    if (!isTauriEnv()) {
      const metas = await storage.list()
      useDraftStore.getState().setRecentDrafts(metas)
    }
  }

  const deleteDraft = async (id: string) => {
    const storage = getStorage()
    await storage.delete(id)
    Analytics.draftDeleted()

    if (id === useDraftStore.getState().draftId) {
      undoStack.current = []
      redoStack.current = []
      updateUndoButtons()

      const metas = await storage.list()
      useDraftStore.getState().setRecentDrafts(metas)

      if (metas.length > 0) {
        await switchDraft(metas[0].id)
      } else {
        await createNewDraft()
      }
    } else {
      const metas = await storage.list()
      useDraftStore.getState().setRecentDrafts(metas)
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
    saveStatus,
    saveNow,
    versions,
    loadVersions,
    restoreVersion,
  }
}
