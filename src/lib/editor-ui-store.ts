import { create } from "zustand"
import { persist } from "zustand/middleware"
export interface EditorUIState {
  rightPanelWidth: number
  rightSidebarOpen: boolean
  rightSidebarTab: "preview" | "chat"

  setRightPanelWidth: (w: number) => void
  setRightSidebarOpen: (v: boolean) => void
  setRightSidebarTab: (t: "preview" | "chat") => void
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
      rightPanelWidth: getInitialPanelWidth("panel-right-width", 480, 360, 0.45),
      rightSidebarOpen: true,
      rightSidebarTab: "preview",

      setRightPanelWidth: (rightPanelWidth) => set({ rightPanelWidth }),
      setRightSidebarOpen: (rightSidebarOpen) => set({ rightSidebarOpen }),
      setRightSidebarTab: (rightSidebarTab) => set({ rightSidebarTab }),
    }),
    {
      name: "editor-ui",
      version: 4,
      migrate: (persisted) => {
        const state = (persisted ?? {}) as Partial<EditorUIState>
        return {
          rightPanelWidth: typeof state.rightPanelWidth === "number" ? state.rightPanelWidth : 480,
          rightSidebarOpen: typeof state.rightSidebarOpen === "boolean" ? state.rightSidebarOpen : true,
          rightSidebarTab: state.rightSidebarTab === "chat" ? "chat" : "preview",
        } as EditorUIState
      },
      partialize: (state) => ({
        rightPanelWidth: state.rightPanelWidth,
        rightSidebarOpen: state.rightSidebarOpen,
        rightSidebarTab: state.rightSidebarTab,
      }),
    }
  )
)
