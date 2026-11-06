import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"

import { DocumentWorkspace, LeftDocumentWorkspace, WorkspacePanelView, getAvailableViewsForPanel } from "./document-workspace"

describe("DocumentWorkspace", () => {
  it("renders document tools as tabs in the open right sidebar", () => {
    const onAddPanel = vi.fn()
    render(
      <DocumentWorkspace
        panels={[
          { id: "right-sidebar", tabs: ["editor", "preview"], activeTab: "editor" },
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
    expect(screen.getByRole("button", { name: "Blocks" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Editor" })).not.toBeInTheDocument()
  })

  it("hides the plus button when all available views are opened across panels", () => {
    render(
      <DocumentWorkspace
        panels={[
          { id: "right-sidebar", tabs: ["editor", "preview", "blocks"], activeTab: "editor" },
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
          { id: "middle", tabs: ["editor", "preview", "blocks"], activeTab: "editor" },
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

  it("has no per-panel new-tab button; views open from the command menu and shortcuts", () => {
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

    expect(screen.queryByRole("button", { name: "Open new tool tab" })).not.toBeInTheDocument()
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

  describe("getAvailableViewsForPanel", () => {
    it("excludes views that are already open in another panel", () => {
      const panels = [
        { id: "middle", tabs: ["blocks" as const], activeTab: "blocks" as const },
        { id: "right-sidebar", tabs: ["editor" as const, "preview" as const], activeTab: "editor" as const },
      ]
      const availableForMiddle = getAvailableViewsForPanel("middle", panels).map((v) => v.view)
      expect(availableForMiddle).toEqual([])

      const availableForRight = getAvailableViewsForPanel("right-sidebar", panels).map((v) => v.view)
      expect(availableForRight).toEqual([])
    })

    it("does not offer blocks to right panel when blocks is in middle panel", () => {
      const panels = [
        { id: "middle", tabs: ["blocks" as const], activeTab: "blocks" as const },
        { id: "right-sidebar", tabs: [], activeTab: "" as any },
      ]
      const available = getAvailableViewsForPanel("right-sidebar", panels).map((v) => v.view)
      expect(available).not.toContain("blocks")
      expect(available).toEqual(["editor", "preview"])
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

      expect(available).toEqual(["preview", "blocks"])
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
    // A panel showing one view has no tab label; the page itself says what it is.
    expect(screen.queryByRole("tab", { name: "Blocks" })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Toggle workspace sidebar" }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("renders centered pill-shaped tabs when a panel holds several views, with no plus button", () => {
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

    expect(screen.queryByRole("button", { name: "Open new tool tab" })).not.toBeInTheDocument()
  })
})
