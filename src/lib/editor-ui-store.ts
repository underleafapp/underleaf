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
  { id: "right-sidebar", tabs: ["agent", "preview"], activeTab: "agent" },
]

export interface EditorUIState {
  workspacePanels: WorkspacePanel[]

  addWorkspacePanel: (view: WorkspaceView) => void
  addWorkspaceTab: (panelId: string, view: WorkspaceView) => void
  removeWorkspaceTab: (panelId: string, view: WorkspaceView) => void
  setActiveWorkspaceTab: (panelId: string, view: WorkspaceView) => void
  resetWorkspace: () => void
}

function isWorkspaceView(value: unknown): value is WorkspaceView {
  return value === "editor" || value === "preview" || value === "diff" || value === "agent"
}

function copyDefaultWorkspace(): WorkspacePanel[] {
  return DEFAULT_WORKSPACE_PANELS.map((panel) => ({ ...panel, tabs: [...panel.tabs] }))
}

function newPanel(view: WorkspaceView): WorkspacePanel {
  return { id: crypto.randomUUID(), tabs: [view], activeTab: view }
}

function normalizeWorkspacePanels(value: unknown): WorkspacePanel[] | null {
  if (!Array.isArray(value)) return null

  const usedViews = new Set<WorkspaceView>()
  const usedIds = new Set<string>()
  const panels: WorkspacePanel[] = []

  for (const candidate of value) {
    if (typeof candidate !== "object" || candidate === null) continue
    const panel = candidate as Partial<WorkspacePanel>
    if (typeof panel.id !== "string" || panel.id.length === 0 || usedIds.has(panel.id) || !Array.isArray(panel.tabs)) continue

    const tabs = panel.tabs.filter((tab): tab is WorkspaceView => isWorkspaceView(tab) && !usedViews.has(tab))
    if (tabs.length === 0) continue

    tabs.forEach((tab) => usedViews.add(tab))
    usedIds.add(panel.id)
    panels.push({
      id: panel.id,
      tabs,
      activeTab: isWorkspaceView(panel.activeTab) && tabs.includes(panel.activeTab) ? panel.activeTab : tabs[0],
    })
  }

  return panels
}

function removeView(panels: WorkspacePanel[], view: WorkspaceView): WorkspacePanel[] {
  return panels
    .map((panel) => {
      if (!panel.tabs.includes(view)) return panel
      const tabs = panel.tabs.filter((tab) => tab !== view)
      return { ...panel, tabs, activeTab: panel.activeTab === view ? tabs[0] : panel.activeTab }
    })
    .filter((panel) => panel.tabs.length > 0)
}

export const useEditorUIStore = create<EditorUIState>()(
  persist(
    (set) => ({
      // The agent is the main surface. Keep the preview available in the
      // shared sidebar while the editor remains opt-in.
      workspacePanels: copyDefaultWorkspace(),

      addWorkspacePanel: (view) => set((state) => {
        const existing = state.workspacePanels.find((panel) => panel.tabs.includes(view))
        if (existing) {
          return {
            workspacePanels: state.workspacePanels.map((panel) => panel.id === existing.id ? { ...panel, activeTab: view } : panel),
          }
        }
        return { workspacePanels: [...state.workspacePanels, newPanel(view)] }
      }),

      addWorkspaceTab: (panelId, view) => set((state) => {
        const target = state.workspacePanels.find((panel) => panel.id === panelId)
        if (!target) return state

        const withoutView = removeView(state.workspacePanels, view)
        const targetAfterRemoval = withoutView.find((panel) => panel.id === panelId)
        if (!targetAfterRemoval) return state

        return {
          workspacePanels: withoutView.map((panel) => panel.id === panelId
            ? { ...panel, tabs: panel.tabs.includes(view) ? panel.tabs : [...panel.tabs, view], activeTab: view }
            : panel),
        }
      }),

      removeWorkspaceTab: (panelId, view) => set((state) => ({
        workspacePanels: state.workspacePanels
          .map((panel) => {
            if (panel.id !== panelId || !panel.tabs.includes(view)) return panel
            const tabs = panel.tabs.filter((tab) => tab !== view)
            return { ...panel, tabs, activeTab: panel.activeTab === view ? tabs[0] : panel.activeTab }
          })
          .filter((panel) => panel.tabs.length > 0),
      })),

      setActiveWorkspaceTab: (panelId, view) => set((state) => ({
        workspacePanels: state.workspacePanels.map((panel) => panel.id === panelId && panel.tabs.includes(view)
          ? { ...panel, activeTab: view }
          : panel),
      })),

      resetWorkspace: () => set({ workspacePanels: copyDefaultWorkspace() }),
    }),
    {
      name: "editor-ui",
      version: 9,
      migrate: (persisted) => {
        const state = (persisted ?? {}) as Partial<EditorUIState>
        const panels = normalizeWorkspacePanels(state.workspacePanels)

        // The secondary tools now share one browser-style sidebar. Preserve an
        // existing editor panel while folding old standalone agent/preview
        // panels into the new sidebar on upgrade.
        if (panels) {
          const toolTabs = panels.flatMap((panel) => panel.tabs.filter((tab) => tab === "editor" || tab === "preview" || tab === "diff"))
          const activeTool = panels.find((panel) => panel.activeTab === "editor" || panel.activeTab === "preview" || panel.activeTab === "diff")?.activeTab
          const sidebarActive = activeTool === "editor" || activeTool === "preview" || activeTool === "diff" ? activeTool : toolTabs[0]

          return {
            workspacePanels: [
              ...(toolTabs.length > 0 ? [{
                id: "right-sidebar",
                tabs: toolTabs,
                activeTab: sidebarActive,
              }] : []),
            ],
          } as EditorUIState
        }

        return {
          workspacePanels: copyDefaultWorkspace(),
        } as EditorUIState
      },
      partialize: (state) => ({ workspacePanels: state.workspacePanels }),
    },
  ),
)
