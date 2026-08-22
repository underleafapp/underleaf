import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, fireEvent, cleanup } from "@testing-library/react"
import { BlockPickerDock } from "./block-picker-dock"
import { useEditorUIStore } from "@/lib/editor-ui-store"
import { useDraftStore } from "@/lib/draft-store"
import type { Block, BlockType } from "@/types/block"

describe("BlockPickerDock", () => {
  const onAdd = vi.fn()
  const defaultProps = {
    onAdd,
    visible: true,
    canAddBlocks: () => true,
    canAddImages: () => true,
  }

  beforeEach(() => {
    localStorage.clear()
    useEditorUIStore.getState().setPinnedBlockTypes([])
    useDraftStore.getState().setBlocks([])
    onAdd.mockClear()
  })

  afterEach(cleanup)

  it("shows empty state with no pinned blocks", () => {
    render(<BlockPickerDock {...defaultProps} />)
    expect(screen.getByText(/Use Add Block/)).toBeDefined()
  })

  it("applies hidden class when not visible", () => {
    const { container } = render(<BlockPickerDock {...defaultProps} visible={false} />)
    const outer = container.firstChild as HTMLElement
    expect(outer.className).toContain("hidden")
  })

  it("renders a button for each pinned block type with its label", () => {
    useEditorUIStore.getState().setPinnedBlockTypes(["toc", "code", "image"])
    render(<BlockPickerDock {...defaultProps} />)
    expect(screen.getByRole("button", { name: "Table of Contents" })).toBeDefined()
    expect(screen.getByRole("button", { name: "Code Block" })).toBeDefined()
    expect(screen.getByRole("button", { name: "Image" })).toBeDefined()
    expect(screen.queryByText(/Use Add Block/)).toBeNull()
  })

  it("calls onAdd with the block type when a pinned block is clicked", () => {
    useEditorUIStore.getState().setPinnedBlockTypes(["math"])
    render(<BlockPickerDock {...defaultProps} />)
    fireEvent.click(screen.getByRole("button", { name: "Math Equation" }))
    expect(onAdd).toHaveBeenCalledWith("math")
    expect(onAdd).toHaveBeenCalledTimes(1)
  })

  it("disables every pinned block when the block limit is reached", () => {
    useEditorUIStore.getState().setPinnedBlockTypes(["toc", "code"])
    render(<BlockPickerDock {...defaultProps} canAddBlocks={() => false} />)
    expect(screen.getByRole("button", { name: "Table of Contents" }).hasAttribute("disabled")).toBe(true)
    expect(screen.getByRole("button", { name: "Code Block" }).hasAttribute("disabled")).toBe(true)
  })

  it("disables only the image button when the image limit is reached", () => {
    useEditorUIStore.getState().setPinnedBlockTypes(["image", "code"])
    render(<BlockPickerDock {...defaultProps} canAddImages={() => false} />)
    expect(screen.getByRole("button", { name: "Image" }).hasAttribute("disabled")).toBe(true)
    expect(screen.getByRole("button", { name: "Code Block" }).hasAttribute("disabled")).toBe(false)
  })

  it("passes the draft store's blocks into canAddBlocks", () => {
    const block = (type: BlockType, id: string): Block => ({
      id,
      type,
      data: {} as Block["data"],
    })
    const canAddBlocks = vi.fn<(blocks: Block[]) => boolean>(() => false)
    useDraftStore.getState().setBlocks([block("toc", "b1"), block("section", "b2")])
    useEditorUIStore.getState().setPinnedBlockTypes(["code"])
    render(<BlockPickerDock {...defaultProps} canAddBlocks={canAddBlocks} />)
    expect(canAddBlocks).toHaveBeenCalledTimes(1)
    const received = canAddBlocks.mock.calls[0][0]
    expect(received.map((b) => b.type)).toEqual(["toc", "section"])
    expect(screen.getByRole("button", { name: "Code Block" }).hasAttribute("disabled")).toBe(true)
  })

  it("adds a block through the context menu Add Block item", async () => {
    useEditorUIStore.getState().setPinnedBlockTypes(["section"])
    render(<BlockPickerDock {...defaultProps} />)
    fireEvent.contextMenu(screen.getByRole("button", { name: "Section" }))
    fireEvent.click(await screen.findByText("Add Block"))
    expect(onAdd).toHaveBeenCalledWith("section")
  })

  it("unpins a block via the context menu and updates the store", async () => {
    useEditorUIStore.getState().setPinnedBlockTypes(["toc", "hr"])
    render(<BlockPickerDock {...defaultProps} />)
    fireEvent.contextMenu(screen.getByRole("button", { name: "Table of Contents" }))
    fireEvent.click(await screen.findByText("Unpin from Dock"))
    expect(useEditorUIStore.getState().pinnedBlockTypes).toEqual(["hr"])
  })

  it("switches layout classes in both visibility directions", () => {
    const hidden = render(<BlockPickerDock {...defaultProps} visible={false} />)
    const hiddenOuter = hidden.container.firstChild as HTMLElement
    expect(hiddenOuter.className).toContain("w-0")
    expect(hiddenOuter.className).toContain("opacity-0")

    cleanup()
    const shown = render(<BlockPickerDock {...defaultProps} visible={true} />)
    const shownOuter = shown.container.firstChild as HTMLElement
    expect(shownOuter.className).toContain("w-12")
    expect(shownOuter.className).toContain("opacity-100")
    expect(shownOuter.className).not.toContain("w-0")
  })

  it("hides the block buttons from layout when not visible", () => {
    useEditorUIStore.getState().setPinnedBlockTypes(["code"])
    const { container } = render(<BlockPickerDock {...defaultProps} visible={false} />)
    const inner = (container.firstChild as HTMLElement).firstChild as HTMLElement
    expect(inner.className).toContain("invisible")

    cleanup()
    const visible = render(<BlockPickerDock {...defaultProps} visible={true} />)
    const visibleInner = (visible.container.firstChild as HTMLElement).firstChild as HTMLElement
    expect(visibleInner.className).not.toContain("invisible")
  })

  it("marks enabled buttons as draggable but not disabled ones", () => {
    useEditorUIStore.getState().setPinnedBlockTypes(["code", "image"])
    render(<BlockPickerDock {...defaultProps} canAddImages={() => false} />)
    expect(screen.getByRole("button", { name: "Code Block" }).draggable).toBe(true)
    expect(screen.getByRole("button", { name: "Image" }).draggable).toBe(false)
  })

  it("sets the dragged type on dragstart and dims the source button", () => {
    useEditorUIStore.getState().setPinnedBlockTypes(["math"])
    render(<BlockPickerDock {...defaultProps} />)
    const dataTransfer = { setData: vi.fn(), effectAllowed: "" } as unknown as DataTransfer
    const btn = screen.getByRole("button", { name: "Math Equation" })
    fireEvent.dragStart(btn, { dataTransfer })
    expect(dataTransfer.setData).toHaveBeenCalledWith("text/plain", "math")
    expect((dataTransfer as any).effectAllowed).toBe("copy")
    expect(btn.className).toContain("opacity-30")
  })

  it("applies block icon colors when enabled and none when disabled", () => {
    useEditorUIStore.getState().setShowBlockIconColors(false)
    useEditorUIStore.getState().setPinnedBlockTypes(["appendix"])
    const plain = render(<BlockPickerDock {...defaultProps} />)
    expect(plain.container.querySelector("svg")?.getAttribute("class")).not.toContain("text-indigo-500")

    cleanup()
    useEditorUIStore.getState().setShowBlockIconColors(true)
    const colored = render(<BlockPickerDock {...defaultProps} />)
    expect(colored.container.querySelector("svg")?.getAttribute("class")).toContain("text-indigo-500")
  })
})
