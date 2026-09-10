import { create } from "zustand"
import { persist } from "zustand/middleware"

/** A view is content that can appear in exactly one workspace panel. */
export type WorkspaceView = "editor" | "preview" | "diff" | "agent"

export interface WorkspacePanel {
  id: string
  tabs: WorkspaceView[]
  activeTab: WorkspaceView
}

export const DEFAULT_WORKSPACE_PANELS: readonly WorkspacePanel[] = [
  { id: "middle", tabs: ["agent"], activeTab: "agent" },
  { id: "right-sidebar", tabs: ["editor", "preview"], activeTab: "editor" },
]

export interface EditorUIState {
  workspacePanels: WorkspacePanel[]
  rightPanelOpen: boolean

  addWorkspacePanel: (view: WorkspaceView) => void
  addWorkspaceTab: (panelId: string, view: WorkspaceView) => void
  removeWorkspaceTab: (panelId: string, view: WorkspaceView) => void
  setActiveWorkspaceTab: (panelId: string, view: WorkspaceView) => void
  setRightPanelOpen: (open: boolean) => void
  toggleRightPanel: () => void
  resetWorkspace: () => void
}

function isWorkspaceView(value: unknown): value is WorkspaceView {
  return value === "editor" || value === "preview" || value === "diff" || value === "agent"
}

function copyDefaultWorkspace(): WorkspacePanel[] {
  return DEFAULT_WORKSPACE_PANELS.map((panel) => ({ ...panel, tabs: [...panel.tabs] }))
}

function normalizeWorkspacePanels(value: unknown): WorkspacePanel[] | null {
  if (!Array.isArray(value)) return null

  const usedViews = new Set<WorkspaceView>()
  const usedIds = new Set<string>()
  const rawPanels: WorkspacePanel[] = []

  for (const candidate of value) {
    if (typeof candidate !== "object" || candidate === null) continue
    const panel = candidate as Partial<WorkspacePanel>
    if (typeof panel.id !== "string" || panel.id.length === 0 || usedIds.has(panel.id) || !Array.isArray(panel.tabs)) continue

    const tabs = panel.tabs.filter((tab): tab is WorkspaceView => isWorkspaceView(tab) && !usedViews.has(tab))
    if (tabs.length === 0 && panel.id !== "middle" && panel.id !== "right-sidebar") continue

    tabs.forEach((tab) => usedViews.add(tab))
    usedIds.add(panel.id)
    rawPanels.push({
      id: panel.id,
      tabs,
      activeTab: isWorkspaceView(panel.activeTab) && tabs.includes(panel.activeTab) ? panel.activeTab : (tabs[0] ?? ("agent" as WorkspaceView)),
    })
  }

  let middlePanel = rawPanels.find((p) => p.id === "middle")
  let rightPanel = rawPanels.find((p) => p.id === "right-sidebar")

  // If right-sidebar has agent, move agent to middle panel
  if (rightPanel?.tabs.includes("agent")) {
    rightPanel.tabs = rightPanel.tabs.filter((t) => t !== "agent")
    if (rightPanel.activeTab === "agent") {
      rightPanel.activeTab = rightPanel.tabs[0] ?? "editor"
    }
    if (!middlePanel) {
      middlePanel = { id: "middle", tabs: ["agent"], activeTab: "agent" }
    } else if (!middlePanel.tabs.includes("agent")) {
      middlePanel.tabs.unshift("agent")
      middlePanel.activeTab = "agent"
    }
  }

  if (!middlePanel) {
    middlePanel = {
      id: "middle",
      tabs: ["agent"],
      activeTab: "agent",
    }
  }

  if (middlePanel.tabs.length === 0 && !rightPanel?.tabs.includes("agent")) {
    middlePanel.tabs = ["agent"]
    middlePanel.activeTab = "agent"
  }

  if (!rightPanel) {
    const defaultRightTabs: WorkspaceView[] = (["editor", "preview"] as WorkspaceView[]).filter((t) => !middlePanel!.tabs.includes(t))
    rightPanel = {
      id: "right-sidebar",
      tabs: defaultRightTabs,
      activeTab: defaultRightTabs[0] ?? "editor",
    }
  }

  return [middlePanel, rightPanel]
}

function removeView(panels: WorkspacePanel[], view: WorkspaceView): WorkspacePanel[] {
  return panels
    .map((panel) => {
      if (!panel.tabs.includes(view)) return panel
      const tabs = panel.tabs.filter((tab) => tab !== view)
      return {
        ...panel,
        tabs,
        activeTab: panel.activeTab === view ? (tabs[0] ?? ("" as WorkspaceView)) : panel.activeTab,
      }
    })
    .filter((panel) => panel.tabs.length > 0 || panel.id === "middle" || panel.id === "right-sidebar")
}

export const useEditorUIStore = create<EditorUIState>()(
  persist(
    (set) => ({
      workspacePanels: copyDefaultWorkspace(),
      rightPanelOpen: true,

      addWorkspacePanel: (view) => set((state) => {
        const existing = state.workspacePanels.find((panel) => panel.tabs.includes(view))
        if (existing) {
          return {
            workspacePanels: state.workspacePanels.map((panel) => panel.id === existing.id ? { ...panel, activeTab: view } : panel),
          }
        }
        // If right panel exists, add to right panel
        const rightPanel = state.workspacePanels.find((p) => p.id === "right-sidebar")
        if (rightPanel) {
          const withoutView = removeView(state.workspacePanels, view)
          return {
            workspacePanels: withoutView.map((panel) => panel.id === "right-sidebar"
              ? { ...panel, tabs: panel.tabs.includes(view) ? panel.tabs : [...panel.tabs, view], activeTab: view }
              : panel),
            rightPanelOpen: true,
          }
        }
        return {
          workspacePanels: [...state.workspacePanels, { id: crypto.randomUUID(), tabs: [view], activeTab: view }],
        }
      }),

      addWorkspaceTab: (panelId, view) => set((state) => {
        const target = state.workspacePanels.find((panel) => panel.id === panelId)
        if (!target) return state

        // Ensure exclusivity: remove view from any panel currently containing it
        const withoutView = removeView(state.workspacePanels, view)
        const targetAfterRemoval = withoutView.find((panel) => panel.id === panelId)
        if (!targetAfterRemoval) return state

        return {
          workspacePanels: withoutView.map((panel) => panel.id === panelId
            ? { ...panel, tabs: panel.tabs.includes(view) ? panel.tabs : [...panel.tabs, view], activeTab: view }
            : panel),
          rightPanelOpen: panelId === "right-sidebar" ? true : state.rightPanelOpen,
        }
      }),

      removeWorkspaceTab: (panelId, view) => set((state) => ({
        workspacePanels: state.workspacePanels
          .map((panel) => {
            if (panel.id !== panelId || !panel.tabs.includes(view)) return panel
            const tabs = panel.tabs.filter((tab) => tab !== view)
            return {
              ...panel,
              tabs,
              activeTab: panel.activeTab === view ? (tabs[0] ?? ("" as WorkspaceView)) : panel.activeTab,
            }
          })
          .filter((panel) => panel.tabs.length > 0 || panel.id === "middle" || panel.id === "right-sidebar"),
      })),

      setActiveWorkspaceTab: (panelId, view) => set((state) => ({
        workspacePanels: state.workspacePanels.map((panel) => panel.id === panelId && panel.tabs.includes(view)
          ? { ...panel, activeTab: view }
          : panel),
      })),

      setRightPanelOpen: (open) => set({ rightPanelOpen: open }),
      toggleRightPanel: () => set((state) => ({ rightPanelOpen: !state.rightPanelOpen })),

      resetWorkspace: () => set({ workspacePanels: copyDefaultWorkspace(), rightPanelOpen: true }),
    }),
    {
      name: "editor-ui",
      version: 11,
      migrate: (persisted) => {
        const state = (persisted ?? {}) as Partial<EditorUIState>
        const panels = normalizeWorkspacePanels(state.workspacePanels)

        if (panels) {
          return {
            workspacePanels: panels,
            rightPanelOpen: state.rightPanelOpen ?? true,
          } as EditorUIState
        }

        return {
          workspacePanels: copyDefaultWorkspace(),
          rightPanelOpen: true,
        } as EditorUIState
      },
      partialize: (state) => ({
        workspacePanels: state.workspacePanels,
        rightPanelOpen: state.rightPanelOpen,
      }),
    },
  ),
)
