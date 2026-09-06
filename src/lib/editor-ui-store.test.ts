import { beforeEach, describe, expect, it } from "vitest"

import { DEFAULT_WORKSPACE_PANELS, useEditorUIStore } from "./editor-ui-store"

function defaultPanels() {
  return DEFAULT_WORKSPACE_PANELS.map((panel) => ({ ...panel, tabs: [...panel.tabs] }))
}

describe("editor workspace state", () => {
  beforeEach(() => {
    useEditorUIStore.setState({ workspacePanels: defaultPanels() })
  })

  it("defaults to AI Agent and PDF Preview tabs in the right sidebar", () => {
    expect(useEditorUIStore.getState().workspacePanels).toEqual(defaultPanels())
  })

  it("adds the editor as a new panel", () => {
    useEditorUIStore.getState().addWorkspacePanel("editor")

    expect(useEditorUIStore.getState().workspacePanels).toEqual(expect.arrayContaining([
      expect.objectContaining({ tabs: ["editor"], activeTab: "editor" }),
    ]))
  })

  it("activates a view in the shared sidebar without duplicating it", () => {
    useEditorUIStore.getState().addWorkspaceTab("right-sidebar", "preview")

    expect(useEditorUIStore.getState().workspacePanels).toEqual([
      { id: "right-sidebar", tabs: ["agent", "preview"], activeTab: "preview" },
    ])
  })

  it("adds the diff view to the shared sidebar once", () => {
    useEditorUIStore.getState().addWorkspaceTab("right-sidebar", "diff")
    useEditorUIStore.getState().addWorkspaceTab("right-sidebar", "diff")

    expect(useEditorUIStore.getState().workspacePanels).toEqual([
      { id: "right-sidebar", tabs: ["agent", "preview", "diff"], activeTab: "diff" },
    ])
  })

  it("removes only the requested tab and collapses an empty panel", () => {
    useEditorUIStore.getState().removeWorkspaceTab("right-sidebar", "preview")

    expect(useEditorUIStore.getState().workspacePanels).toEqual([
      { id: "right-sidebar", tabs: ["agent"], activeTab: "agent" },
    ])
  })
})
