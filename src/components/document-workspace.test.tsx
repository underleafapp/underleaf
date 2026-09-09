import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"

import { DocumentWorkspace } from "./document-workspace"

describe("DocumentWorkspace", () => {
  it("renders document tools as tabs in the open right sidebar", () => {
    const onAddPanel = vi.fn()
    render(
      <DocumentWorkspace
        panels={[
          { id: "right-sidebar", tabs: ["editor", "preview", "diff"], activeTab: "editor" },
        ]}
        onAddPanel={onAddPanel}
        onAddTab={vi.fn()}
        onRemoveTab={vi.fn()}
        onActiveTabChange={vi.fn()}
        onClose={vi.fn()}
        open
        renderView={(view) => <div>{view}</div>}
      />,
    )

    expect(screen.getByRole("complementary", { name: "Workspace sidebar" })).toBeInTheDocument()
    expect(screen.getByRole("region", { name: "Editor panel" })).toHaveTextContent("editor")
    expect(screen.getByRole("tab", { name: "PDF Preview" })).toBeInTheDocument()
    expect(screen.getByRole("tab", { name: "Diff" })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("tab", { name: "PDF Preview" }))
  })

  it("offers Editor, PDF Preview, and Diff from an empty workspace", () => {
    render(
      <DocumentWorkspace
        panels={[]}
        onAddPanel={vi.fn()}
        onAddTab={vi.fn()}
        onRemoveTab={vi.fn()}
        onActiveTabChange={vi.fn()}
        onClose={vi.fn()}
        open
        renderView={(view) => <div>{view}</div>}
      />,
    )

    expect(screen.getByRole("button", { name: "Editor" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "PDF Preview" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Diff" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "AI Agent" })).not.toBeInTheDocument()
  })

  it("hides the plus button when all tabs are opened", () => {
    render(
      <DocumentWorkspace
        panels={[
          { id: "right-sidebar", tabs: ["editor", "preview", "diff"], activeTab: "editor" },
        ]}
        onAddPanel={vi.fn()}
        onAddTab={vi.fn()}
        onRemoveTab={vi.fn()}
        onActiveTabChange={vi.fn()}
        onClose={vi.fn()}
        open
        renderView={(view) => <div>{view}</div>}
      />,
    )

    expect(screen.queryByRole("button", { name: "Open new tool tab" })).not.toBeInTheDocument()
  })

  it("shows the plus button when at least one tab is not yet opened", () => {
    render(
      <DocumentWorkspace
        panels={[
          { id: "right-sidebar", tabs: ["editor", "preview"], activeTab: "editor" },
        ]}
        onAddPanel={vi.fn()}
        onAddTab={vi.fn()}
        onRemoveTab={vi.fn()}
        onActiveTabChange={vi.fn()}
        onClose={vi.fn()}
        open
        renderView={(view) => <div>{view}</div>}
      />,
    )

    expect(screen.getByRole("button", { name: "Open new tool tab" })).toBeInTheDocument()
  })
})
