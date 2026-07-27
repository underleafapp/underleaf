import { useState, useEffect, useRef, useCallback } from "react"
import { genDraftId } from "@/lib/utils"
import { Analytics } from "@/lib/analytics"
import { toast } from "sonner"
import type { Block, VariableDefinition } from "@/types/block"
import { getDefaultVariables } from "@/types/block"
import type { TemplateDefinition } from "@/types/template"
import type { PdfOptions } from "@/lib/api"
import { defaultPdfOptions } from "@/lib/api"
import { getStorage, isTauriEnv } from "./storage-adapter"
import type { DraftMeta, VersionSnapshot } from "./draft-storage"
import { isDataCloneError, isBlobStorageError, getMaxDrafts, revokeImageUrls, restoreBlocksFromSnapshot } from "./draft-storage"
import { createDefaultBlocks, getTemplate } from "./template-registry"
import { scheduleAutoSync, deleteDraftFromCloud } from "./draft-sync"

const MAX_UNDO = 50

function deepCloneBlocks(blocks: Block[]): Block[] {
  return blocks.map(b => ({
    ...b,
    data: { ...b.data },
  }))
}

export function useDraft(requestedDraftId?: string, plan: string = "anonymous") {
  const maxDrafts = getMaxDrafts(plan)
  const [isLoaded, setIsLoaded] = useState(false)
  const [draftId, setDraftId] = useState("")
  const [template, setTemplate] = useState<string>("blank")
  const [blocks, setBlocks] = useState<Block[]>(() => createDefaultBlocks("blank"))
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [title, setTitle] = useState("Untitled Document")
  const [pdfOptions, rawSetPdfOptions] = useState<PdfOptions>(defaultPdfOptions)
  const [agentSessionId, setAgentSessionId] = useState<string | null>(null)
  const [variables, setVariables] = useState<VariableDefinition[]>(() => getDefaultVariables())

  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle")
  const [versions, setVersions] = useState<VersionSnapshot[]>([])

  const undoStack = useRef<Array<{ blocks: Block[]; title: string; selectedId: string | null; pdfOptions: PdfOptions; template: string; variables: VariableDefinition[] }>>([])
  const redoStack = useRef<typeof undoStack.current>([])
  const undoDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)
  const lastLoadedIdRef = useRef<string | null>(null)

  const updateUndoButtons = useCallback(() => {
    setCanUndo(undoStack.current.length > 0)
    setCanRedo(redoStack.current.length > 0)
  }, [])

  const setPdfOptions = useCallback((val: PdfOptions | ((prev: PdfOptions) => PdfOptions)) => {
    rawSetPdfOptions((prev) => {
      const next = typeof val === "function" ? val(prev) : val
      return { ...defaultPdfOptions, ...next }
    })
  }, [])

  const [recentDrafts, setRecentDrafts] = useState<DraftMeta[]>([])

  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const currentRef = useRef({ draftId, title, blocks, selectedId, pdfOptions, template, agentSessionId, variables })
  currentRef.current = { draftId, title, blocks, selectedId, pdfOptions, template, agentSessionId, variables }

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
          revokeImageUrls(blocks)
          setDraftId(draft.id)
          setTitle(draft.title)
          setTemplate(draft.template || "blank")
          setBlocks(draft.blocks)
          setSelectedId(draft.selectedId ?? draft.blocks[0]?.id ?? null)
          setPdfOptions(draft.pdfOptions)
          setVariables(draft.variables || getDefaultVariables())
          setAgentSessionId(null)
        } else {
          const newId = genDraftId()
          lastLoadedIdRef.current = newId
          setDraftId(newId)
        }
      } catch (err: any) {
        const msg = err?.message || "Failed to load drafts"
        toast.error(msg)
        const newId = genDraftId()
        lastLoadedIdRef.current = newId
        setDraftId(newId)
      }
      try {
        const metas = await storage.list()
        setRecentDrafts(metas)
      } catch {
        // non-critical
      }
      setIsLoaded(true)
    })()
  }, [requestedDraftId])

  const saveNow = useCallback(async () => {
    const { draftId, title, blocks, selectedId, pdfOptions, template, agentSessionId, variables } = currentRef.current
    if (!hasChanged(blocks, title, selectedId, pdfOptions, template)) {
      setSaveStatus("saved")
      return
    }
    setSaveStatus("saving")
    const storage = getStorage()
    let lastError: unknown
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await storage.save(draftId, title, pdfOptions, blocks, selectedId, template, agentSessionId ?? undefined, maxDrafts, variables)
        await storage.saveVersionSnapshot(draftId, title, blocks, selectedId, pdfOptions, variables, { type: "manual_save" })
        scheduleAutoSync(draftId)
        setSaveStatus("saved")
        return
      } catch (err) {
        lastError = err
        break
      }
    }
    setSaveStatus("error")
    if (lastError && !isDataCloneError(lastError) && !isBlobStorageError(lastError)) {
      const msg = lastError instanceof Error ? lastError.message : "Failed to save draft"
      toast.error(msg)
    }
  }, [])

  const lastSaveHashRef = useRef<string | null>(null)

  function computeHash(blocks: Block[], title: string, selectedId: string | null, pdfOptions: PdfOptions, template: string): string {
    const blocksData = blocks.map((b) => ({ id: b.id, type: b.type, data: { ...b.data, file: undefined, preview: undefined } }))
    return JSON.stringify({ blocks: blocksData, title, selectedId, pdfOptions: { ...pdfOptions }, template })
  }

  function hasChanged(blocks: Block[], title: string, selectedId: string | null, pdfOptions: PdfOptions, template: string): boolean {
    const hash = computeHash(blocks, title, selectedId, pdfOptions, template)
    if (hash === lastSaveHashRef.current) return false
    lastSaveHashRef.current = hash
    return true
  }

  const lastVersionTimeRef = useRef(0)

  useEffect(() => {
    if (!isLoaded) return
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current)
    saveTimeoutRef.current = setTimeout(() => {
      const { draftId, title, blocks, selectedId, pdfOptions, template, agentSessionId, variables } = currentRef.current
      if (!hasChanged(blocks, title, selectedId, pdfOptions, template)) {
        setSaveStatus("idle")
        return
      }
      setSaveStatus("saving")
      ;(async () => {
        const storage = getStorage()
        let lastError: unknown
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            await storage.save(draftId, title, pdfOptions, blocks, selectedId, template, agentSessionId ?? undefined, maxDrafts, variables)
            const now = Date.now()
            if (now - lastVersionTimeRef.current > 30000) {
              lastVersionTimeRef.current = now
              await storage.saveVersionSnapshot(draftId, title, blocks, selectedId, pdfOptions, variables, { type: "auto_save" })
            }
            scheduleAutoSync(draftId)
            setSaveStatus("saved")
            return
          } catch (err) {
            lastError = err
            break
          }
        }
        setSaveStatus("error")
        if (lastError && !isDataCloneError(lastError) && !isBlobStorageError(lastError)) {
          const msg = lastError instanceof Error ? lastError.message : "Failed to auto-save"
          toast.error(msg)
        }
      })()
    }, 1500)
    return () => { if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current) }
  }, [blocks, title, selectedId, pdfOptions, template, agentSessionId, isLoaded])

  useEffect(() => {
    if (saveStatus === "saved") {
      const timer = setTimeout(() => setSaveStatus("idle"), 3000)
      return () => clearTimeout(timer)
    }
  }, [saveStatus])

  useEffect(() => {
    const handleVisibility = () => {
      if (document.hidden) {
        const { draftId, title, blocks, selectedId, pdfOptions, template, agentSessionId, variables } = currentRef.current
        const storage = getStorage()
        storage.save(draftId, title, pdfOptions, blocks, selectedId, template, agentSessionId ?? undefined, maxDrafts, variables).catch((err) => {
          if (isDataCloneError(err) || isBlobStorageError(err)) return
          const msg = err instanceof Error ? err.message : "Failed to save on close"
          toast.error(msg)
        })
      }
    }
    document.addEventListener("visibilitychange", handleVisibility)
    return () => document.removeEventListener("visibilitychange", handleVisibility)
  }, [])

  const pushUndo = useCallback(() => {
    const { blocks, title, selectedId, pdfOptions, template, variables } = currentRef.current
    undoStack.current.push({
      blocks: deepCloneBlocks(blocks),
      title,
      selectedId,
      pdfOptions: { ...pdfOptions },
      template,
      variables: [...variables],
    })
    if (undoStack.current.length > MAX_UNDO) {
      undoStack.current.shift()
    }
    redoStack.current = []
    updateUndoButtons()
  }, [updateUndoButtons])

  const pushUndoDebounced = useCallback(() => {
    if (undoDebounceRef.current) clearTimeout(undoDebounceRef.current)
    undoDebounceRef.current = setTimeout(() => {
      pushUndo()
    }, 2000)
  }, [pushUndo])

  useEffect(() => {
    return () => {
      if (undoDebounceRef.current) clearTimeout(undoDebounceRef.current)
    }
  }, [])

  const undo = useCallback(() => {
    const snapshot = undoStack.current.pop()
    if (!snapshot) return
    const { blocks: currentBlocks, title: currentTitle, selectedId: currentSelectedId, pdfOptions: currentPdfOptions, template: currentTemplate, variables: currentVariables } = currentRef.current
    redoStack.current.push({
      blocks: deepCloneBlocks(currentBlocks),
      title: currentTitle,
      selectedId: currentSelectedId,
      pdfOptions: { ...currentPdfOptions },
      template: currentTemplate,
      variables: [...currentVariables],
    })
    setBlocks(snapshot.blocks)
    setTitle(snapshot.title)
    setSelectedId(snapshot.selectedId)
    setPdfOptions(snapshot.pdfOptions)
    setTemplate(snapshot.template)
    setVariables(snapshot.variables)
    updateUndoButtons()
    Analytics.undo()
  }, [updateUndoButtons, setPdfOptions])

  const redo = useCallback(() => {
    const snapshot = redoStack.current.pop()
    if (!snapshot) return
    const { blocks: currentBlocks, title: currentTitle, selectedId: currentSelectedId, pdfOptions: currentPdfOptions, template: currentTemplate, variables: currentVariables } = currentRef.current
    undoStack.current.push({
      blocks: deepCloneBlocks(currentBlocks),
      title: currentTitle,
      selectedId: currentSelectedId,
      pdfOptions: { ...currentPdfOptions },
      template: currentTemplate,
      variables: [...currentVariables],
    })
    setBlocks(snapshot.blocks)
    setTitle(snapshot.title)
    setSelectedId(snapshot.selectedId)
    setPdfOptions(snapshot.pdfOptions)
    setTemplate(snapshot.template)
    setVariables(snapshot.variables)
    updateUndoButtons()
    Analytics.redo()
  }, [updateUndoButtons, setPdfOptions])

  const loadVersions = useCallback(async () => {
    const { draftId } = currentRef.current
    if (!draftId) return
    const storage = getStorage()
    const snaps = await storage.getVersionSnapshots(draftId)
    setVersions(snaps)
  }, [])

  // Listen for snapshot changes from other tabs
  useEffect(() => {
    try {
      const bc = new BroadcastChannel("underleaf-snapshots")
      bc.onmessage = (event) => {
        if (event.data?.type === "snapshot-added" && event.data?.draftId === currentRef.current.draftId) {
          loadVersions()
        }
      }
      return () => bc.close()
    } catch {}
  }, [loadVersions])

  const restoreVersion = useCallback(async (snapshot: VersionSnapshot) => {
    const restoredBlocks = await restoreBlocksFromSnapshot(snapshot)
    pushUndo()
    revokeImageUrls(currentRef.current.blocks)
    setBlocks(restoredBlocks)
    setTitle(snapshot.data.title)
    setSelectedId(snapshot.data.selectedId)
    setPdfOptions(snapshot.data.pdfOptions as PdfOptions)
    setVariables(snapshot.data.variables || getDefaultVariables())
  }, [pushUndo, setPdfOptions])

  const switchDraft = useCallback(async (id: string) => {
    const storage = getStorage()
    const draft = await storage.load(id)
    if (!draft) return
    revokeImageUrls(blocks)
    undoStack.current = []
    redoStack.current = []
    updateUndoButtons()
    lastLoadedIdRef.current = draft.id
    setDraftId(draft.id)
    setTitle(draft.title)
    setTemplate(draft.template || "blank")
    setBlocks(draft.blocks)
    setSelectedId(draft.selectedId ?? draft.blocks[0]?.id ?? null)
    setPdfOptions(draft.pdfOptions)
    setVariables(draft.variables || getDefaultVariables())
    setAgentSessionId(draft.agentSessionId ?? null)
    const metas = await storage.list()
    setRecentDrafts(metas)
    Analytics.draftSwitched()
  }, [updateUndoButtons])

  const createNewDraft = useCallback(async (templateOrId?: string | TemplateDefinition) => {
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

    revokeImageUrls(blocks)
    lastLoadedIdRef.current = newDraftId
    setDraftId(newDraftId)
    setTitle(newTitle)
    setTemplate(tid)
    setBlocks(defaultBlocks)
    setSelectedId(newSelectedId)
    setPdfOptions(mergedOptions)
    setVariables(getDefaultVariables())
    setAgentSessionId(null)
    
    await storage.save(newDraftId, newTitle, mergedOptions, defaultBlocks, newSelectedId, tid, undefined, maxDrafts, getDefaultVariables())
    Analytics.draftCreated(tid)

    if (!isTauriEnv()) {
      const metas = await storage.list()
      setRecentDrafts(metas)
    }
  }, [updateUndoButtons])

  const deleteDraft = useCallback(async (id: string) => {
    const storage = getStorage()
    await storage.delete(id)
    deleteDraftFromCloud(id).catch(() => {})
    Analytics.draftDeleted()

    if (id === currentRef.current.draftId) {
      undoStack.current = []
      redoStack.current = []
      updateUndoButtons()

      const metas = await storage.list()
      setRecentDrafts(metas)

      if (metas.length > 0) {
        await switchDraft(metas[0].id)
      } else {
        await createNewDraft()
      }
    } else {
      const metas = await storage.list()
      setRecentDrafts(metas)
    }
  }, [updateUndoButtons, switchDraft, createNewDraft])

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
