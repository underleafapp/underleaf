import { useState, useEffect, useRef, useCallback } from "react"
import { saveDraft, loadLatestDraft, loadDraft, loadDraftMetas, type DraftMeta } from "./draft-storage"
import type { Block } from "@/types/block"
import type { PdfOptions } from "@/lib/api"
import { defaultPdfOptions } from "@/lib/api"

const defaultBlocks: Block[] = [
  {
    id: "1",
    type: "cover",
    data: { title: "", author: "", subject: "", date: new Date().toISOString().split("T")[0], college: "", registrationNumber: "" },
  },
  {
    id: "2",
    type: "section",
    data: { heading: "Problem Statement", content: "" },
  },
  {
    id: "3",
    type: "code",
    data: { language: "python", code: "", caption: "" },
  },
  {
    id: "4",
    type: "section",
    data: { heading: "Output", content: "" },
  },
  {
    id: "5",
    type: "problem",
    data: { number: 1, question: "", solution: "" },
  },
]

export function useDraft(requestedDraftId?: string) {
  const [isLoaded, setIsLoaded] = useState(false)
  const [draftId, setDraftId] = useState("")
  const [blocks, setBlocks] = useState<Block[]>(defaultBlocks)
  const [selectedId, setSelectedId] = useState<string | null>(defaultBlocks[0]?.id ?? null)
  const [title, setTitle] = useState("Untitled Assignment")
  const [pdfOptions, setPdfOptions] = useState<PdfOptions>(defaultPdfOptions)
  const [recentDrafts, setRecentDrafts] = useState<DraftMeta[]>([])

  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const currentRef = useRef({ draftId, title, blocks, selectedId, pdfOptions })
  currentRef.current = { draftId, title, blocks, selectedId, pdfOptions }

  useEffect(() => {
    ;(async () => {
      const draft = requestedDraftId ? await loadDraft(requestedDraftId) : await loadLatestDraft()
      if (draft) {
        setDraftId(draft.id)
        setTitle(draft.title)
        setBlocks(draft.blocks)
        setSelectedId(draft.selectedId ?? draft.blocks[0]?.id ?? null)
        setPdfOptions(draft.pdfOptions)
      } else {
        setDraftId(crypto.randomUUID())
      }
      const metas = await loadDraftMetas()
      setRecentDrafts(metas)
      setIsLoaded(true)
    })()
  }, [])

  useEffect(() => {
    if (!isLoaded) return
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current)
    saveTimeoutRef.current = setTimeout(() => {
      const { draftId, title, blocks, selectedId, pdfOptions } = currentRef.current
      saveDraft(draftId, title, pdfOptions, blocks, selectedId)
    }, 1000)
    return () => { if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current) }
  }, [blocks, title, selectedId, pdfOptions, isLoaded])

  useEffect(() => {
    const handleVisibility = () => {
      if (document.hidden) {
        const { draftId, title, blocks, selectedId, pdfOptions } = currentRef.current
        saveDraft(draftId, title, pdfOptions, blocks, selectedId)
      }
    }
    document.addEventListener("visibilitychange", handleVisibility)
    return () => document.removeEventListener("visibilitychange", handleVisibility)
  }, [])

  const switchDraft = useCallback(async (id: string) => {
    const draft = await loadDraft(id)
    if (!draft) return
    setDraftId(draft.id)
    setTitle(draft.title)
    setBlocks(draft.blocks)
    setSelectedId(draft.selectedId ?? draft.blocks[0]?.id ?? null)
    setPdfOptions(draft.pdfOptions)
    const metas = await loadDraftMetas()
    setRecentDrafts(metas)
  }, [])

  const createNewDraft = useCallback(async () => {
    setDraftId(crypto.randomUUID())
    setTitle("Untitled Assignment")
    setBlocks(defaultBlocks)
    setSelectedId(defaultBlocks[0]?.id ?? null)
    setPdfOptions(defaultPdfOptions)
    const metas = await loadDraftMetas()
    setRecentDrafts(metas)
  }, [])

  return {
    isLoaded,
    draftId,
    blocks,
    setBlocks,
    selectedId,
    setSelectedId,
    title,
    setTitle,
    pdfOptions,
    setPdfOptions,
    recentDrafts,
    switchDraft,
    createNewDraft,
  }
}
