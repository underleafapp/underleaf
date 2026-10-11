import { beforeEach, describe, expect, it } from "vitest"

import { DEFAULT_WORKSPACE_PANELS, useEditorUIStore } from "./editor-ui-store"

function defaultPanels() {
  return DEFAULT_WORKSPACE_PANELS.map((panel) => ({ ...panel, tabs: [...panel.tabs] }))
}

describe("editor workspace state", () => {
  beforeEach(() => {
    useEditorUIStore.setState({ workspacePanels: defaultPanels() })
  })

  it("defaults to blocks on the left, editor and agent in the middle, and preview on the right", () => {
    expect(useEditorUIStore.getState().workspacePanels).toEqual([
      { id: "left", tabs: ["blocks"], activeTab: "blocks" },
      { id: "middle", tabs: ["editor", "agent"], activeTab: "editor" },
      { id: "right-sidebar", tabs: ["preview"], activeTab: "preview" },
    ])
    expect(useEditorUIStore.getState().leftPanelOpen).toBe(true)
    expect(useEditorUIStore.getState().rightPanelOpen).toBe(true)
  })

  it("adds a new view exclusively by removing it from the other panel", () => {
    // Agent is in the middle panel. If we add it to right-sidebar, it moves there.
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
    expect(right?.tabs).toEqual(["preview"])
    expect(right?.activeTab).toBe("preview")
  })

  it("adds the diff view once to right-sidebar", () => {
    useEditorUIStore.getState().addWorkspaceTab("right-sidebar", "diff")
    useEditorUIStore.getState().addWorkspaceTab("right-sidebar", "diff")

    const right = useEditorUIStore.getState().workspacePanels.find((p) => p.id === "right-sidebar")
    expect(right?.tabs).toEqual(["preview", "diff"])
    expect(right?.activeTab).toBe("diff")
  })

  it("adds the blocks view to right-sidebar", () => {
    useEditorUIStore.getState().addWorkspaceTab("right-sidebar", "blocks")

    const right = useEditorUIStore.getState().workspacePanels.find((p) => p.id === "right-sidebar")
    expect(right?.tabs).toEqual(["preview", "blocks"])
    expect(right?.activeTab).toBe("blocks")
  })

  it("removes tab and keeps empty panel in store for empty state", () => {
    useEditorUIStore.getState().removeWorkspaceTab("middle", "editor")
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

  it("toggles and sets left panel open state", () => {
    useEditorUIStore.getState().toggleLeftPanel()
    expect(useEditorUIStore.getState().leftPanelOpen).toBe(false)

    useEditorUIStore.getState().setLeftPanelOpen(true)
    expect(useEditorUIStore.getState().leftPanelOpen).toBe(true)
  })

  it("adds a view to left panel and removes it from other panels", () => {
    useEditorUIStore.getState().addWorkspaceTab("left", "editor")

    const panels = useEditorUIStore.getState().workspacePanels
    const left = panels.find((p) => p.id === "left")
    const middle = panels.find((p) => p.id === "middle")

    expect(left?.tabs).toContain("editor")
    expect(left?.activeTab).toBe("editor")
    expect(middle?.tabs).not.toContain("editor")
  })
})
