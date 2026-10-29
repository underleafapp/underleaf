import { beforeEach, describe, expect, it } from "vitest"

import { DEFAULT_WORKSPACE_PANELS, useEditorUIStore } from "./editor-ui-store"

function defaultPanels() {
  return DEFAULT_WORKSPACE_PANELS.map((panel) => ({ ...panel, tabs: [...panel.tabs] }))
}

describe("editor workspace state", () => {
  beforeEach(() => {
    useEditorUIStore.setState({ workspacePanels: defaultPanels() })
  })

  it("defaults to blocks on the left, editor in the middle, and preview on the right", () => {
    expect(useEditorUIStore.getState().workspacePanels).toEqual([
      { id: "left", tabs: ["blocks"], activeTab: "blocks" },
      { id: "middle", tabs: ["editor"], activeTab: "editor" },
      { id: "right-sidebar", tabs: ["preview"], activeTab: "preview" },
    ])
    expect(useEditorUIStore.getState().leftPanelOpen).toBe(true)
    expect(useEditorUIStore.getState().rightPanelOpen).toBe(true)
  })

  it("adds a new view exclusively by removing it from the other panel", () => {
    // Blocks is in the left panel. If we add it to right-sidebar, it moves there.
    useEditorUIStore.getState().addWorkspaceTab("right-sidebar", "blocks")

    const panels = useEditorUIStore.getState().workspacePanels
    const left = panels.find((p) => p.id === "left")
    const right = panels.find((p) => p.id === "right-sidebar")

    expect(left?.tabs).not.toContain("blocks")
    expect(right?.tabs).toContain("blocks")
    expect(right?.activeTab).toBe("blocks")
  })

  it("activates an existing view without duplicating it", () => {
    useEditorUIStore.getState().addWorkspaceTab("right-sidebar", "preview")

    const right = useEditorUIStore.getState().workspacePanels.find((p) => p.id === "right-sidebar")
    expect(right?.tabs).toEqual(["preview"])
    expect(right?.activeTab).toBe("preview")
  })

  it("adds the blocks view to right-sidebar", () => {
    useEditorUIStore.getState().addWorkspaceTab("right-sidebar", "blocks")

    const right = useEditorUIStore.getState().workspacePanels.find((p) => p.id === "right-sidebar")
    expect(right?.tabs).toEqual(["preview", "blocks"])
    expect(right?.activeTab).toBe("blocks")
  })

  it("removes tab and keeps empty panel in store for empty state", () => {
    useEditorUIStore.getState().removeWorkspaceTab("middle", "editor")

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

  it("drops the removed agent view from persisted layouts", () => {
    const migrate = useEditorUIStore.persist.getOptions().migrate!
    const migrated = migrate({
      workspacePanels: [
        { id: "left", tabs: ["blocks", "agent"], activeTab: "agent" },
        { id: "middle", tabs: ["editor"], activeTab: "editor" },
        { id: "right-sidebar", tabs: ["preview", "agent"], activeTab: "preview" },
      ],
    }, 13) as { workspacePanels: Array<{ tabs: string[]; activeTab: string }> }

    expect(migrated.workspacePanels.flatMap((panel) => panel.tabs)).not.toContain("agent")
    for (const panel of migrated.workspacePanels) expect(panel.tabs).toContain(panel.activeTab)
  })

  it("drops the removed diff view from persisted layouts", () => {
    const migrate = useEditorUIStore.persist.getOptions().migrate!
    const migrated = migrate({
      workspacePanels: [
        { id: "left", tabs: ["blocks"], activeTab: "blocks" },
        { id: "middle", tabs: ["editor", "diff"], activeTab: "diff" },
        { id: "right-sidebar", tabs: ["preview"], activeTab: "preview" },
      ],
    }, 14) as { workspacePanels: Array<{ tabs: string[]; activeTab: string }> }

    expect(migrated.workspacePanels.flatMap((panel) => panel.tabs)).not.toContain("diff")
    for (const panel of migrated.workspacePanels) expect(panel.tabs).toContain(panel.activeTab)
  })
})
