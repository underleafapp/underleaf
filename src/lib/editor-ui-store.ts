import { create } from "zustand"
import { persist } from "zustand/middleware"
import { ALL_BLOCK_TYPES, type BlockType } from "@/types/block"

const DEFAULT_PINNED_TYPES: BlockType[] = [
  "heading", "paragraph", "toc", "appendix", "pagebreak", "hr",
  "code", "image", "table", "math", "barchart", "mermaid", "drawing",
  "callout", "blockquote", "definition", "list", "footnote",
]

export interface EditorUIState {
  leftPanelWidth: number
  rightPanelWidth: number
  pinnedBlockTypes: BlockType[]
  showBlockDock: boolean
  /** Legacy migration flag. PDF is now a publishing/export surface. */
  showPdfPreview: boolean
  leftSidebarTab: "blocks" | "history"
  rightPanelTab: "preview" | "source"
  rightSidebarOpen: boolean
  rightSidebarTab: "preview" | "chat"
  centerTab: "editor" | "agent"
  showBlockIconColors: boolean

  setLeftPanelWidth: (w: number) => void
  setRightPanelWidth: (w: number) => void
  setPinnedBlockTypes: (t: BlockType[]) => void
  togglePinnedType: (type: BlockType) => void
  setShowBlockDock: (v: boolean) => void
  setShowPdfPreview: (v: boolean) => void
  setLeftSidebarTab: (t: "blocks" | "history") => void
  setRightPanelTab: (t: "preview" | "source") => void
  setRightSidebarOpen: (v: boolean) => void
  setRightSidebarTab: (t: "preview" | "chat") => void
  setCenterTab: (t: "editor" | "agent") => void
  setShowBlockIconColors: (v: boolean) => void
}

function getInitialPanelWidth(key: string, defaultVal: number, min: number, maxFraction: number): number {
  if (typeof window === "undefined") return defaultVal
  try {
    const stored = localStorage.getItem(key)
    if (!stored) return defaultVal
    const parsed = Number(stored)
    if (!Number.isFinite(parsed)) return defaultVal
    return Math.max(min, Math.min(window.innerWidth * maxFraction, parsed))
  } catch {
    return defaultVal
  }
}

export const useEditorUIStore = create<EditorUIState>()(
  persist(
    (set) => ({
      leftPanelWidth: getInitialPanelWidth("panel-left-width", 320, 240, 0.35),
      rightPanelWidth: getInitialPanelWidth("panel-right-width", 480, 360, 0.45),
      pinnedBlockTypes: DEFAULT_PINNED_TYPES,
      showBlockDock: false,
      // The web document is the product now. PDF lives in Export PDF.
      showPdfPreview: false,
      leftSidebarTab: "blocks",
      rightPanelTab: "preview",
      rightSidebarOpen: true,
      rightSidebarTab: "preview",
      centerTab: "editor",
      showBlockIconColors: true,

      setLeftPanelWidth: (leftPanelWidth) => set({ leftPanelWidth }),
      setRightPanelWidth: (rightPanelWidth) => set({ rightPanelWidth }),
      setPinnedBlockTypes: (pinnedBlockTypes) => set({ pinnedBlockTypes }),
      togglePinnedType: (type) =>
        set((s) => ({
          pinnedBlockTypes: s.pinnedBlockTypes.includes(type)
            ? s.pinnedBlockTypes.filter((t) => t !== type)
            : [...s.pinnedBlockTypes, type],
        })),
      setShowBlockDock: (showBlockDock) => set({ showBlockDock }),
      setShowPdfPreview: (showPdfPreview) => set({ showPdfPreview }),
      setLeftSidebarTab: (leftSidebarTab) => set({ leftSidebarTab }),
      setRightPanelTab: (rightPanelTab) => set({ rightPanelTab }),
      setRightSidebarOpen: (rightSidebarOpen) => set({ rightSidebarOpen }),
      setRightSidebarTab: (rightSidebarTab) => set({ rightSidebarTab }),
      setCenterTab: (centerTab) => set({ centerTab }),
      setShowBlockIconColors: (showBlockIconColors) => set({ showBlockIconColors }),
    }),
    {
      name: "editor-ui",
      version: 3,
      migrate: (persisted) => {
        const state = (persisted ?? {}) as Partial<EditorUIState>
        return {
          ...state,
          pinnedBlockTypes: Array.isArray(state.pinnedBlockTypes)
            ? state.pinnedBlockTypes.filter((t) =>
                (ALL_BLOCK_TYPES as readonly string[]).includes(t),
              )
            : DEFAULT_PINNED_TYPES,
          showPdfPreview: false,
          rightSidebarOpen: typeof state.rightSidebarOpen === "boolean" ? state.rightSidebarOpen : true,
          rightSidebarTab: state.rightSidebarTab === "chat" ? "chat" : "preview",
        } as EditorUIState
      },
      partialize: (state) => ({
        leftPanelWidth: state.leftPanelWidth,
        rightPanelWidth: state.rightPanelWidth,
        pinnedBlockTypes: state.pinnedBlockTypes,
        showBlockDock: state.showBlockDock,
        // Retained only while /new still contains the old pane code. New
        // sessions and migrations always start false.
        showPdfPreview: state.showPdfPreview,
        rightSidebarOpen: state.rightSidebarOpen,
        rightSidebarTab: state.rightSidebarTab,
        showBlockIconColors: state.showBlockIconColors,
      }),
    }
  )
)
