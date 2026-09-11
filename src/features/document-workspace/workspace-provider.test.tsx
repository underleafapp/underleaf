import { describe, expect, it } from "vitest"
import { render, screen } from "@testing-library/react"
import { DocumentWorkspaceProvider, useDocumentWorkspace } from "./workspace-provider"

function WorkspaceProbe() {
  const workspace = useDocumentWorkspace()
  return (
    <output data-testid="workspace-probe">
      {workspace.middlePanel.activeTab}:{workspace.workspacePanels.length}:{workspace.leftPanelOpen ? "open" : "closed"}
    </output>
  )
}

describe("DocumentWorkspaceProvider", () => {
  it("exposes a compact view model to workspace consumers", () => {
    render(
      <DocumentWorkspaceProvider>
        <WorkspaceProbe />
      </DocumentWorkspaceProvider>,
    )
    expect(screen.getByTestId("workspace-probe")).toHaveTextContent("editor:3:open")
  })
})
