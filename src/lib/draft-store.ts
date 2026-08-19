import { create } from "zustand"
import type { Block, VariableDefinition } from "@/types/block"
import type { PdfOptions } from "@/lib/api"
import { defaultPdfOptions } from "@/lib/pdf-options"
import type { DraftMeta, VersionSnapshot } from "./draft-storage"
import { getDefaultVariables } from "@/types/block"

type PdfOptionsOrUpdater = PdfOptions | ((prev: PdfOptions) => PdfOptions)

export interface DraftState {
  isLoaded: boolean
  draftId: string
  template: string
  blocks: Block[]
  selectedId: string | null
  title: string
  pdfOptions: PdfOptions
  agentSessionId: string | null
  variables: VariableDefinition[]
  saveStatus: "idle" | "saving" | "saved" | "error"
  recentDrafts: DraftMeta[]
  versions: VersionSnapshot[]
  canUndo: boolean
  canRedo: boolean
  blockRevision: number
  contentRevision: number
  globalRevision: number
  savedRevision: number
}

export interface DraftActions {
  setIsLoaded: (v: boolean) => void
  setDraftId: (id: string) => void
  setTemplate: (t: string) => void
  setBlocks: (b: Block[] | ((prev: Block[]) => Block[])) => void
  setSelectedId: (id: string | null | ((prev: string | null) => string | null)) => void
  setTitle: (t: string) => void
  setPdfOptions: (v: PdfOptionsOrUpdater) => void
  setAgentSessionId: (id: string | null) => void
  setVariables: (v: VariableDefinition[]) => void
  setSaveStatus: (s: "idle" | "saving" | "saved" | "error") => void
  markSaved: (revision?: number) => void
  setRecentDrafts: (d: DraftMeta[]) => void
  setVersions: (v: VersionSnapshot[]) => void
  setCanUndo: (v: boolean) => void
  setCanRedo: (v: boolean) => void

  replaceDraftState: (s: Partial<{
    draftId: string; template: string; blocks: Block[]; selectedId: string | null
    title: string; pdfOptions: PdfOptions; agentSessionId: string | null
    variables: VariableDefinition[]
  }>) => void

  captureSnapshot: () => DraftSnapshot

  resetDraftStore: () => void
}

export type DraftSnapshot = Pick<DraftState, "blocks" | "title" | "selectedId" | "pdfOptions" | "template" | "variables">

const initialState: DraftState = {
  isLoaded: false,
  draftId: "",
  template: "blank",
  blocks: [],
  selectedId: null,
  title: "Untitled Document",
  pdfOptions: defaultPdfOptions,
  agentSessionId: null,
  variables: getDefaultVariables(),
  saveStatus: "idle",
  recentDrafts: [],
  versions: [],
  canUndo: false,
  canRedo: false,
  blockRevision: 0,
  contentRevision: 0,
  globalRevision: 0,
  savedRevision: 0,
}

export const useDraftStore = create<DraftState & DraftActions>((set, get) => ({
  ...initialState,

  setIsLoaded: (v) => set({ isLoaded: v }),
  setDraftId: (draftId) => set({ draftId }),
  setTemplate: (template) => set((s) => ({ template, globalRevision: s.globalRevision + 1 })),
  setBlocks: (b) => set((s) => ({
    blocks: typeof b === "function" ? b(s.blocks) : b,
    blockRevision: s.blockRevision + 1,
    contentRevision: s.contentRevision + 1,
    globalRevision: s.globalRevision + 1,
  })),
  setSelectedId: (selectedId) => set((s) => ({
    selectedId: typeof selectedId === "function" ? (selectedId as (prev: string | null) => string | null)(s.selectedId) : selectedId,
    globalRevision: s.globalRevision + 1,
  })),
  setTitle: (title) => set((s) => ({ title: typeof title === "string" ? title : "Untitled Document", contentRevision: s.contentRevision + 1, globalRevision: s.globalRevision + 1 })),
  setPdfOptions: (v) => set((s) => ({
    pdfOptions: { ...defaultPdfOptions, ...(typeof v === "function" ? v(s.pdfOptions) : v) },
    contentRevision: s.contentRevision + 1,
    globalRevision: s.globalRevision + 1,
  })),
  setAgentSessionId: (agentSessionId) => set((s) => ({ agentSessionId, globalRevision: s.globalRevision + 1 })),
  setVariables: (variables) => set((s) => ({ variables, contentRevision: s.contentRevision + 1, globalRevision: s.globalRevision + 1 })),
  setSaveStatus: (saveStatus) => set({ saveStatus }),
  markSaved: (revision) => set((s) => ({ savedRevision: Math.max(s.savedRevision, revision ?? s.globalRevision) })),
  setRecentDrafts: (recentDrafts) => set({ recentDrafts }),
  setVersions: (versions) => set({ versions }),
  setCanUndo: (canUndo) => set({ canUndo }),
  setCanRedo: (canRedo) => set({ canRedo }),

  replaceDraftState: (s) => set((state) => {
    const changesCompiledContent = "blocks" in s || "title" in s || "pdfOptions" in s || "variables" in s
    return {
      ...s,
      title: typeof s.title === "string" ? s.title : "Untitled Document",
      blockRevision: "blocks" in s ? state.blockRevision + 1 : state.blockRevision,
      contentRevision: changesCompiledContent ? state.contentRevision + 1 : state.contentRevision,
      globalRevision: state.globalRevision + 1,
    }
  }),
  captureSnapshot: () => {
    const { blocks, title, selectedId, pdfOptions, template, variables } = get()
    return { blocks: blocks.map(b => ({ ...b, data: { ...b.data } })), title, selectedId, pdfOptions: { ...pdfOptions }, template, variables: [...variables] }
  },

  resetDraftStore: () => set({ ...initialState, blockRevision: 0, contentRevision: 0, globalRevision: 0, savedRevision: 0 }),
}))
