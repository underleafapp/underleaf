"use client"

import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react"
import { useLeftWorkspaceWidth, useWorkspaceWidth } from "@/lib/sidebar-storage"
import { useEditorUIStore, type WorkspacePanel, type WorkspaceView } from "@/lib/editor-ui-store"
import { withLayoutTransition } from "@/lib/layout-transition"

export interface DocumentWorkspaceContextValue {
  workspacePanels: WorkspacePanel[]
  middlePanel: WorkspacePanel
  leftPanelOpen: boolean
  rightPanelOpen: boolean
  leftWorkspaceWidth: number
  workspaceWidth: number
  setLeftPanelOpen: (open: boolean) => void
  toggleLeftPanel: () => void
  setRightPanelOpen: (open: boolean) => void
  toggleRightPanel: () => void
  setLeftWorkspaceWidth: (width: number) => void
  setWorkspaceWidth: (width: number) => void
  addWorkspacePanel: (view: WorkspaceView) => void
  addWorkspaceTab: (panelId: string, view: WorkspaceView) => void
  removeWorkspaceTab: (panelId: string, view: WorkspaceView) => void
  setActiveWorkspaceTab: (panelId: string, view: WorkspaceView) => void
  panelForView: (view: WorkspaceView) => WorkspacePanel | undefined
  showWorkspaceView: (view: WorkspaceView) => void
}

const DocumentWorkspaceContext = createContext<DocumentWorkspaceContextValue | null>(null)

/** Compose workspace state and commands behind a narrow feature boundary. */
export function DocumentWorkspaceProvider({ children }: { children: ReactNode }) {
  const value = useDocumentWorkspaceModel()
  return <DocumentWorkspaceContext value={value}>{children}</DocumentWorkspaceContext>
}

export function useDocumentWorkspace(): DocumentWorkspaceContextValue {
  const value = useContext(DocumentWorkspaceContext)
  if (!value) throw new Error("useDocumentWorkspace must be used inside DocumentWorkspaceProvider")
  return value
}

export function useDocumentWorkspaceModel(): DocumentWorkspaceContextValue {
  const leftPanelOpen = useEditorUIStore((state) => state.leftPanelOpen)
  const setLeftPanelOpenNow = useEditorUIStore((state) => state.setLeftPanelOpen)
  const toggleLeftPanelNow = useEditorUIStore((state) => state.toggleLeftPanel)
  const [leftWorkspaceWidth, setLeftWorkspaceWidth] = useLeftWorkspaceWidth()
  const [workspaceWidth, setWorkspaceWidth] = useWorkspaceWidth()
  const workspacePanels = useEditorUIStore((state) => state.workspacePanels)
  const rightPanelOpen = useEditorUIStore((state) => state.rightPanelOpen)
  const setRightPanelOpenNow = useEditorUIStore((state) => state.setRightPanelOpen)
  const toggleRightPanelNow = useEditorUIStore((state) => state.toggleRightPanel)
  const addWorkspacePanel = useEditorUIStore((state) => state.addWorkspacePanel)
  const addWorkspaceTab = useEditorUIStore((state) => state.addWorkspaceTab)
  const removeWorkspaceTab = useEditorUIStore((state) => state.removeWorkspaceTab)
  const setActiveWorkspaceTab = useEditorUIStore((state) => state.setActiveWorkspaceTab)

  // Opening and closing side panels animates the layout; everything else
  // (tab switches, widths while dragging) stays instant.
  const setLeftPanelOpen = useCallback((open: boolean) => {
    if (open === useEditorUIStore.getState().leftPanelOpen) return
    withLayoutTransition(() => setLeftPanelOpenNow(open), { anchor: "end" })
  }, [setLeftPanelOpenNow])
  const toggleLeftPanel = useCallback(() => withLayoutTransition(toggleLeftPanelNow, { anchor: "end" }), [toggleLeftPanelNow])
  const setRightPanelOpen = useCallback((open: boolean) => {
    if (open === useEditorUIStore.getState().rightPanelOpen) return
    withLayoutTransition(() => setRightPanelOpenNow(open))
  }, [setRightPanelOpenNow])
  const toggleRightPanel = useCallback(() => withLayoutTransition(toggleRightPanelNow), [toggleRightPanelNow])

  const middlePanel = useMemo(() => (
    workspacePanels.find((panel) => panel.id === "middle") ?? {
      id: "middle",
      tabs: ["editor"] as WorkspaceView[],
      activeTab: "editor" as WorkspaceView,
    }
  ), [workspacePanels])

  const panelForView = useCallback((view: WorkspaceView) => (
    workspacePanels.find((panel) => panel.tabs.includes(view))
  ), [workspacePanels])

  const showWorkspaceView = useCallback((view: WorkspaceView) => {
    const { leftPanelOpen: leftOpen, rightPanelOpen: rightOpen } = useEditorUIStore.getState()
    const panel = panelForView(view)
    const isLeft = panel?.id === "left" || panel?.id === "left-sidebar"
    const rightPanel = workspacePanels.find((candidate) => candidate.id === "right-sidebar")
    const opensPanel = panel
      ? (panel.id === "right-sidebar" && !rightOpen) || (isLeft && !leftOpen)
      : Boolean(rightPanel) && !rightOpen
    const apply = () => {
      if (panel) {
        setActiveWorkspaceTab(panel.id, view)
        if (panel.id === "right-sidebar") setRightPanelOpenNow(true)
        if (isLeft) setLeftPanelOpenNow(true)
        return
      }
      if (rightPanel) {
        addWorkspaceTab(rightPanel.id, view)
        setRightPanelOpenNow(true)
        return
      }
      addWorkspacePanel(view)
    }
    if (opensPanel) withLayoutTransition(apply, { anchor: isLeft ? "end" : "start" })
    else apply()
  }, [addWorkspacePanel, addWorkspaceTab, panelForView, setActiveWorkspaceTab, setLeftPanelOpenNow, setRightPanelOpenNow, workspacePanels])

  return useMemo(() => ({
    workspacePanels,
    middlePanel,
    leftPanelOpen,
    rightPanelOpen,
    leftWorkspaceWidth,
    workspaceWidth,
    setLeftPanelOpen,
    toggleLeftPanel,
    setRightPanelOpen,
    toggleRightPanel,
    setLeftWorkspaceWidth,
    setWorkspaceWidth,
    addWorkspacePanel,
    addWorkspaceTab,
    removeWorkspaceTab,
    setActiveWorkspaceTab,
    panelForView,
    showWorkspaceView,
  }), [addWorkspacePanel, addWorkspaceTab, leftPanelOpen, leftWorkspaceWidth, middlePanel, panelForView, removeWorkspaceTab, rightPanelOpen, setActiveWorkspaceTab, setLeftPanelOpen, setLeftWorkspaceWidth, setRightPanelOpen, setWorkspaceWidth, showWorkspaceView, toggleLeftPanel, toggleRightPanel, workspacePanels, workspaceWidth])
}
