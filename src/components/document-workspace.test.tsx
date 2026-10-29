import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"

import { DocumentWorkspace, LeftDocumentWorkspace, WorkspacePanelView, getAvailableViewsForPanel } from "./document-workspace"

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

  it("does not offer Blocks in empty state when Blocks is open in the other panel", () => {
    render(
      <DocumentWorkspace
        panels={[
          { id: "middle", tabs: ["blocks"], activeTab: "blocks" },
          { id: "right-sidebar", tabs: [], activeTab: "" as any },
        ]}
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
    expect(screen.queryByRole("button", { name: "Blocks" })).not.toBeInTheDocument()
  })

  it("offers only views that are not already open in another panel", () => {
    render(
      <DocumentWorkspace
        panels={[
          { id: "middle", tabs: ["editor"], activeTab: "editor" },
          { id: "right-sidebar", tabs: [], activeTab: "" as any },
        ]}
        onAddTab={vi.fn()}
        onRemoveTab={vi.fn()}
        onActiveTabChange={vi.fn()}
        onClose={vi.fn()}
        open
        renderView={(view) => <div>{view}</div>}
      />,
    )

    expect(screen.getByRole("button", { name: "PDF Preview" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Diff" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Blocks" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Editor" })).not.toBeInTheDocument()
  })

  it("hides the plus button when all available views are opened across panels", () => {
    render(
      <DocumentWorkspace
        panels={[
          { id: "right-sidebar", tabs: ["editor", "preview", "diff", "blocks"], activeTab: "editor" },
        ]}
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

  it("hides the plus button when an empty panel has no unused views", () => {
    render(
      <DocumentWorkspace
        panels={[
          { id: "middle", tabs: ["editor", "preview", "diff", "blocks"], activeTab: "editor" },
          { id: "right-sidebar", tabs: [], activeTab: "" as any },
        ]}
        onAddTab={vi.fn()}
        onRemoveTab={vi.fn()}
        onActiveTabChange={vi.fn()}
        onClose={vi.fn()}
        open
        renderView={(view) => <div>{view}</div>}
      />,
    )

    expect(screen.getByText("All views are currently open in the workspace.")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Open new tool tab" })).not.toBeInTheDocument()
  })

  it("shows the plus button when at least one tab is not yet opened", () => {
    render(
      <DocumentWorkspace
        panels={[
          { id: "middle", tabs: ["blocks"], activeTab: "blocks" },
          { id: "right-sidebar", tabs: ["editor", "preview"], activeTab: "editor" },
        ]}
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

  it("triggers onClose when the panel collapse button is clicked", () => {
    const onClose = vi.fn()
    render(
      <DocumentWorkspace
        panels={[
          { id: "right-sidebar", tabs: ["editor"], activeTab: "editor" },
        ]}
        onAddTab={vi.fn()}
        onRemoveTab={vi.fn()}
        onActiveTabChange={vi.fn()}
        onClose={onClose}
        open
        renderView={(view) => <div>{view}</div>}
      />,
    )

    fireEvent.click(screen.getByRole("button", { name: "Toggle workspace sidebar" }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("renders resizer handle when onWidthChange is provided", () => {
    const onWidthChange = vi.fn()
    render(
      <DocumentWorkspace
        panels={[
          { id: "right-sidebar", tabs: ["editor"], activeTab: "editor" },
        ]}
        onAddPanel={vi.fn()}
        onAddTab={vi.fn()}
        onRemoveTab={vi.fn()}
        onActiveTabChange={vi.fn()}
        onClose={vi.fn()}
        open
        onWidthChange={onWidthChange}
        renderView={(view) => <div>{view}</div>}
      />,
    )

    expect(screen.getByRole("separator", { name: "Resize workspace panel" })).toBeInTheDocument()
  })

  it("applies custom width style when width prop is provided", () => {
    render(
      <DocumentWorkspace
        panels={[
          { id: "right-sidebar", tabs: ["editor"], activeTab: "editor" },
        ]}
        onAddPanel={vi.fn()}
        onAddTab={vi.fn()}
        onRemoveTab={vi.fn()}
        onActiveTabChange={vi.fn()}
        onClose={vi.fn()}
        open
        width={650}
        renderView={(view) => <div>{view}</div>}
      />,
    )

    const aside = screen.getByRole("complementary", { name: "Workspace sidebar" })
    expect(aside).toHaveStyle({ width: "650px" })
  })

  it("allows middle panel with blocks to move editor or preview into its launcher", () => {
    const onAddTab = vi.fn()
    const panels = [
      { id: "middle", tabs: ["blocks" as const], activeTab: "blocks" as const },
      { id: "right-sidebar", tabs: ["editor" as const, "preview" as const], activeTab: "editor" as const },
    ]

    render(
      <WorkspacePanelView
        panel={panels[0]}
        allPanels={panels}
        onAddTab={onAddTab}
        onRemoveTab={vi.fn()}
        onActiveTabChange={vi.fn()}
        renderView={(view) => <div>View: {view}</div>}
      />,
    )

    // Open launcher via "+" button
    const plusBtn = screen.getByRole("button", { name: "Open new tool tab" })
    expect(plusBtn).toBeInTheDocument()
    fireEvent.click(plusBtn)

    // Verify it doesn't say "All views are currently open in the workspace."
    expect(screen.queryByText("All views are currently open in the workspace.")).not.toBeInTheDocument()

    // Existing panel launchers can move views from another panel.
    expect(screen.getByRole("button", { name: "Editor" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "PDF Preview" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Diff" })).toBeInTheDocument()
    // Blocks is already in this panel, so not offered
    expect(screen.queryByRole("button", { name: "Blocks" })).not.toBeInTheDocument()

    // Clicking Editor invokes onAddTab with ("middle", "editor")
    fireEvent.click(screen.getByRole("button", { name: "Editor" }))
    expect(onAddTab).toHaveBeenCalledWith("middle", "editor")
  })

  describe("getAvailableViewsForPanel", () => {
    it("excludes views that are already open in another panel", () => {
      const panels = [
        { id: "middle", tabs: ["blocks" as const], activeTab: "blocks" as const },
        { id: "right-sidebar", tabs: ["editor" as const, "preview" as const], activeTab: "editor" as const },
      ]
      const availableForMiddle = getAvailableViewsForPanel("middle", panels).map((v) => v.view)
      expect(availableForMiddle).toEqual(["diff"])

      const availableForRight = getAvailableViewsForPanel("right-sidebar", panels).map((v) => v.view)
      expect(availableForRight).toEqual(["diff"])
    })

    it("does not offer blocks to right panel when blocks is in middle panel", () => {
      const panels = [
        { id: "middle", tabs: ["blocks" as const], activeTab: "blocks" as const },
        { id: "right-sidebar", tabs: [], activeTab: "" as any },
      ]
      const available = getAvailableViewsForPanel("right-sidebar", panels).map((v) => v.view)
      expect(available).not.toContain("blocks")
      expect(available).toEqual(["editor", "preview", "diff"])
    })

    it("offers blocks when blocks is not in any panel", () => {
      const panels = [
        { id: "middle", tabs: ["editor" as const], activeTab: "editor" as const },
        { id: "right-sidebar", tabs: ["preview" as const], activeTab: "preview" as const },
      ]
      const availableForMiddle = getAvailableViewsForPanel("middle", panels).map((v) => v.view)
      expect(availableForMiddle).toContain("blocks")
      const availableForRight = getAvailableViewsForPanel("right-sidebar", panels).map((v) => v.view)
      expect(availableForRight).toContain("blocks")
    })

    it("does not offer any view already open in another panel to an empty panel", () => {
      const panels = [
        { id: "middle", tabs: ["editor" as const], activeTab: "editor" as const },
        { id: "right-sidebar", tabs: [], activeTab: "" as any },
      ]

      const available = getAvailableViewsForPanel("right-sidebar", panels).map((v) => v.view)

      expect(available).toEqual(["preview", "diff", "blocks"])
      expect(available).not.toContain("editor")
    })
  })
})

describe("LeftDocumentWorkspace", () => {
  it("renders left workspace panel with resizer and collapse button", () => {
    const onClose = vi.fn()
    render(
      <LeftDocumentWorkspace
        panels={[
          { id: "left", tabs: ["blocks"], activeTab: "blocks" },
        ]}
        onAddTab={vi.fn()}
        onRemoveTab={vi.fn()}
        onActiveTabChange={vi.fn()}
        onClose={onClose}
        open
        renderView={(view) => <div>{view} content</div>}
      />,
    )

    expect(screen.getByRole("complementary", { name: "Left workspace panel" })).toBeInTheDocument()
    expect(screen.getByRole("region", { name: "Blocks panel" })).toHaveTextContent("blocks content")
    expect(screen.getByRole("tab", { name: "Blocks" })).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Toggle workspace sidebar" }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("renders centered pill-shaped tabs and a separate floating plus button on the right", () => {
    const panels = [
      { id: "middle", tabs: ["editor" as const, "preview" as const], activeTab: "editor" as const },
    ]

    render(
      <WorkspacePanelView
        panel={panels[0]}
        allPanels={panels}
        onAddTab={vi.fn()}
        onRemoveTab={vi.fn()}
        onActiveTabChange={vi.fn()}
        renderView={(view) => <div>View: {view}</div>}
      />,
    )

    const tablist = screen.getByRole("tablist", { name: "Workspace tabs" })
    expect(tablist).toBeInTheDocument()
    expect(tablist).toHaveClass("rounded-full")

    const plusBtn = screen.getByRole("button", { name: "Open new tool tab" })
    expect(plusBtn).toBeInTheDocument()
    expect(plusBtn).toHaveClass("rounded-full")
    // Ensure the plus button is separate from the tablist (not a child of tablist)
    expect(tablist).not.toContainElement(plusBtn)
  })
})
