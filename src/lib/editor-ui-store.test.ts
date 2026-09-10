import { beforeEach, describe, expect, it } from "vitest"

import { DEFAULT_WORKSPACE_PANELS, useEditorUIStore } from "./editor-ui-store"

function defaultPanels() {
  return DEFAULT_WORKSPACE_PANELS.map((panel) => ({ ...panel, tabs: [...panel.tabs] }))
}

describe("editor workspace state", () => {
  beforeEach(() => {
    useEditorUIStore.setState({ workspacePanels: defaultPanels() })
  })

  it("defaults to middle panel with agent and right sidebar with editor and preview", () => {
    expect(useEditorUIStore.getState().workspacePanels).toEqual([
      { id: "middle", tabs: ["agent"], activeTab: "agent" },
      { id: "right-sidebar", tabs: ["editor", "preview"], activeTab: "editor" },
    ])
    expect(useEditorUIStore.getState().rightPanelOpen).toBe(true)
  })

  it("adds a new view exclusively by removing it from the other panel", () => {
    // Agent is in middle panel. If we add agent to right-sidebar, it moves from middle to right-sidebar.
    useEditorUIStore.getState().addWorkspaceTab("right-sidebar", "agent")

    const panels = useEditorUIStore.getState().workspacePanels
    const middle = panels.find((p) => p.id === "middle")
    const right = panels.find((p) => p.id === "right-sidebar")

    expect(middle?.tabs).not.toContain("agent")
    expect(right?.tabs).toContain("agent")
    expect(right?.activeTab).toBe("agent")
  })

  it("activates an existing view without duplicating it", () => {
    useEditorUIStore.getState().addWorkspaceTab("right-sidebar", "preview")

    const right = useEditorUIStore.getState().workspacePanels.find((p) => p.id === "right-sidebar")
    expect(right?.tabs).toEqual(["editor", "preview"])
    expect(right?.activeTab).toBe("preview")
  })

  it("adds the diff view once to right-sidebar", () => {
    useEditorUIStore.getState().addWorkspaceTab("right-sidebar", "diff")
    useEditorUIStore.getState().addWorkspaceTab("right-sidebar", "diff")

    const right = useEditorUIStore.getState().workspacePanels.find((p) => p.id === "right-sidebar")
    expect(right?.tabs).toEqual(["editor", "preview", "diff"])
    expect(right?.activeTab).toBe("diff")
  })

  it("removes tab and keeps empty panel in store for empty state", () => {
    useEditorUIStore.getState().removeWorkspaceTab("middle", "agent")

    const middle = useEditorUIStore.getState().workspacePanels.find((p) => p.id === "middle")
    expect(middle).toBeDefined()
    expect(middle?.tabs).toEqual([])
  })

  it("toggles and sets right panel open state", () => {
    useEditorUIStore.getState().toggleRightPanel()
    expect(useEditorUIStore.getState().rightPanelOpen).toBe(false)

    useEditorUIStore.getState().setRightPanelOpen(true)
    expect(useEditorUIStore.getState().rightPanelOpen).toBe(true)
  })
})
