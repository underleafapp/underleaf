import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { DocumentOutline } from "./document-outline"
import { useDraftStore } from "@/lib/draft-store"
import type { Block } from "@/types/block"

const blocks: Block[] = [
  { id: "intro", type: "section", data: { heading: "Introduction", content: "", level: 1 } },
  { id: "code", type: "code", data: { language: "ts", code: "const x = 1" } },
  { id: "detail", type: "section", data: { heading: "Details", content: "", level: 2 } },
  { id: "chart", type: "barchart", data: { title: "Revenue", labels: [], datasets: [], caption: "", colors: [], barBorderRadius: 1, showValues: false } },
  { id: "end", type: "section", data: { heading: "Conclusion", content: "", level: 1 } },
]

describe("DocumentOutline", () => {
  beforeEach(() => {
    useDraftStore.getState().resetDraftStore()
    useDraftStore.setState({ blocks, selectedId: "intro" })
  })

  it("renders hierarchy, collapses sections, and searches through collapsed branches", async () => {
    render(<DocumentOutline />)
    fireEvent.click(screen.getByRole("button", { name: "Document outline" }))
    const tree = await screen.findByRole("tree", { name: "Document blocks" })

    expect(within(tree).getAllByRole("treeitem")).toHaveLength(5)
    expect(within(tree).getByRole("treeitem", { name: /Introduction/ })).toHaveAttribute("aria-level", "1")
    expect(within(tree).getByRole("treeitem", { name: /Details/ })).toHaveAttribute("aria-level", "2")

    fireEvent.click(screen.getByTestId("outline-toggle-intro"))
    expect(within(tree).getAllByRole("treeitem")).toHaveLength(2)
    fireEvent.change(screen.getByRole("textbox", { name: "Search document outline" }), { target: { value: "Revenue" } })
    expect(within(tree).getByText("Revenue")).toBeInTheDocument()
    expect(within(tree).getAllByRole("treeitem")).toHaveLength(3)
  })

  it("navigates to a block and closes the popover", async () => {
    const target = document.createElement("div")
    target.dataset.editorBlockId = "code"
    target.scrollIntoView = vi.fn()
    document.body.appendChild(target)

    render(<DocumentOutline />)
    fireEvent.click(screen.getByRole("button", { name: "Document outline" }))
    fireEvent.click(await screen.findByRole("treeitem", { name: "Code Block" }))

    expect(useDraftStore.getState().selectedId).toBe("code")
    expect(screen.queryByRole("tree", { name: "Document blocks" })).not.toBeInTheDocument()
    await vi.waitFor(() => expect(target.scrollIntoView).toHaveBeenCalled())
    expect(target).toHaveFocus()
    target.remove()
  })

  it("reveals the ancestor path when selection changes externally", async () => {
    render(<DocumentOutline />)
    fireEvent.click(screen.getByRole("button", { name: "Document outline" }))
    const tree = await screen.findByRole("tree", { name: "Document blocks" })
    fireEvent.click(screen.getByTestId("outline-toggle-intro"))
    expect(within(tree).queryByRole("treeitem", { name: "Revenue, Bar Chart" })).not.toBeInTheDocument()

    act(() => useDraftStore.getState().setSelectedId("chart"))

    await waitFor(() => expect(within(tree).getByRole("treeitem", { name: "Revenue, Bar Chart" })).toHaveAttribute("aria-selected", "true"))
  })

  it("reveals the selected path when the hierarchy changes", async () => {
    useDraftStore.setState({ selectedId: "end" })
    render(<DocumentOutline />)
    fireEvent.click(screen.getByRole("button", { name: "Document outline" }))
    const tree = await screen.findByRole("tree", { name: "Document blocks" })
    fireEvent.click(screen.getByTestId("outline-toggle-intro"))

    act(() => {
      useDraftStore.getState().setBlocks(blocks.map((item) => (
        item.id === "end" ? { ...item, data: { ...item.data, level: 2 } } as Block : item
      )))
    })

    await waitFor(() => {
      expect(within(tree).getByRole("treeitem", { name: "Conclusion, Section" })).toHaveAttribute("aria-selected", "true")
    })
  })

  it("does not change collapsed state while search forces branches open", async () => {
    render(<DocumentOutline />)
    fireEvent.click(screen.getByRole("button", { name: "Document outline" }))
    const tree = await screen.findByRole("tree", { name: "Document blocks" })
    const search = screen.getByRole("textbox", { name: "Search document outline" })
    fireEvent.change(search, { target: { value: "Revenue" } })
    fireEvent.click(screen.getByTestId("outline-toggle-intro"))
    fireEvent.change(search, { target: { value: "" } })

    expect(within(tree).getAllByRole("treeitem")).toHaveLength(5)
  })

  it("includes hidden status in the accessible treeitem name", async () => {
    useDraftStore.setState({
      blocks: blocks.map((item) => item.id === "chart" ? { ...item, disabled: true } : item),
    })
    render(<DocumentOutline />)
    fireEvent.click(screen.getByRole("button", { name: "Document outline" }))

    expect(await screen.findByRole("treeitem", { name: "Revenue, Bar Chart, Hidden" })).toBeInTheDocument()
  })

  it("moves through visible rows with arrow keys", async () => {
    render(<DocumentOutline />)
    fireEvent.click(screen.getByRole("button", { name: "Document outline" }))
    const intro = await screen.findByRole("treeitem", { name: "Introduction, Section" })
    intro.focus()
    fireEvent.keyDown(intro, { key: "ArrowDown" })
    expect(screen.getByRole("treeitem", { name: "Code Block" })).toHaveFocus()
    fireEvent.keyDown(screen.getByRole("treeitem", { name: "Code Block" }), { key: "ArrowLeft" })
    expect(intro).toHaveFocus()

    const search = screen.getByRole("textbox", { name: "Search document outline" })
    search.focus()
    fireEvent.keyDown(search, { key: "ArrowDown" })
    expect(intro).toHaveFocus()
  })

  it("exposes row actions that keep the popover open", async () => {
    const onDuplicateBlock = vi.fn()
    const onMoveBlockToTop = vi.fn()
    const onMoveBlockToBottom = vi.fn()
    render(<DocumentOutline onDuplicateBlock={onDuplicateBlock} onMoveBlockToTop={onMoveBlockToTop} onMoveBlockToBottom={onMoveBlockToBottom} />)
    fireEvent.click(screen.getByRole("button", { name: "Document outline" }))

    const actions = await screen.findByRole("group", { name: "Actions for Revenue" })
    fireEvent.click(within(actions).getByRole("button", { name: "Duplicate Revenue" }))
    fireEvent.click(within(actions).getByRole("button", { name: "Move Revenue to top" }))
    fireEvent.click(within(actions).getByRole("button", { name: "Move Revenue to bottom" }))

    expect(onDuplicateBlock).toHaveBeenCalledWith("chart")
    expect(onMoveBlockToTop).toHaveBeenCalledWith("chart")
    expect(onMoveBlockToBottom).toHaveBeenCalledWith("chart")
    expect(screen.queryByRole("tree", { name: "Document blocks" })).toBeInTheDocument()
  })

  it("triggers row actions from the keyboard", async () => {
    const onDuplicateBlock = vi.fn()
    const onMoveBlockToTop = vi.fn()
    const onMoveBlockToBottom = vi.fn()
    render(<DocumentOutline onDuplicateBlock={onDuplicateBlock} onMoveBlockToTop={onMoveBlockToTop} onMoveBlockToBottom={onMoveBlockToBottom} />)
    fireEvent.click(screen.getByRole("button", { name: "Document outline" }))
    const code = await screen.findByRole("treeitem", { name: "Code Block" })
    code.focus()

    fireEvent.keyDown(code, { key: "d" })
    expect(onDuplicateBlock).toHaveBeenCalledWith("code")
    fireEvent.keyDown(code, { key: "Home", altKey: true })
    expect(onMoveBlockToTop).toHaveBeenCalledWith("code")
    fireEvent.keyDown(code, { key: "End", altKey: true })
    expect(onMoveBlockToBottom).toHaveBeenCalledWith("code")

    fireEvent.keyDown(code, { key: "D", shiftKey: true })
    expect(onDuplicateBlock).toHaveBeenCalledTimes(1)
  })

  it("renders no row actions when no handlers are provided", async () => {
    render(<DocumentOutline />)
    fireEvent.click(screen.getByRole("button", { name: "Document outline" }))
    await screen.findByRole("treeitem", { name: "Introduction, Section" })
    expect(screen.queryByRole("group", { name: /Actions for/ })).not.toBeInTheDocument()
  })
})
