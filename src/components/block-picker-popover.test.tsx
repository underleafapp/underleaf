import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react"
import { BlockPickerPopover } from "./block-picker-popover"
import { useEditorUIStore } from "@/lib/editor-ui-store"

describe("BlockPickerPopover", () => {
  const onAddBlock = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    useEditorUIStore.getState().setPinnedBlockTypes([])
  })

  afterEach(cleanup)

  it("renders the Add Block trigger", () => {
    render(<BlockPickerPopover onAddBlock={onAddBlock} />)
    expect(screen.getByRole("button", { name: "Add Block" })).toBeDefined()
  })

  it("opens the picker and shows category labels with short labels", async () => {
    render(<BlockPickerPopover onAddBlock={onAddBlock} />)
    fireEvent.click(screen.getByRole("button", { name: "Add Block" }))
    expect(await screen.findByRole("button", { name: /Heading/i })).toBeDefined()
    expect(screen.getByRole("button", { name: /Text/i })).toBeDefined()
    expect(screen.getByRole("button", { name: /Divider/i })).toBeDefined()
    expect(screen.getByRole("button", { name: /TOC/i })).toBeDefined()
    expect(screen.getByRole("button", { name: /Math/i })).toBeDefined()
  })

  it("shows full labels for blocks without a short label", async () => {
    render(<BlockPickerPopover onAddBlock={onAddBlock} />)
    fireEvent.click(screen.getByRole("button", { name: "Add Block" }))
    expect(await screen.findByRole("button", { name: /Bibliography/i })).toBeDefined()
    expect(screen.getByRole("button", { name: /Experience/i })).toBeDefined()
  })

  it("calls onAddBlock and closes when a block type is chosen", async () => {
    render(<BlockPickerPopover onAddBlock={onAddBlock} />)
    fireEvent.click(screen.getByRole("button", { name: "Add Block" }))
    fireEvent.click(await screen.findByRole("button", { name: /Heading/i }))
    expect(onAddBlock).toHaveBeenCalledWith("heading")
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.queryByRole("button", { name: /Heading/i })).toBeNull()
  })

  it("pins a block via the pin button", async () => {
    render(<BlockPickerPopover onAddBlock={onAddBlock} />)
    fireEvent.click(screen.getByRole("button", { name: "Add Block" }))
    const headingBtn = await screen.findByRole("button", { name: /Heading/i })
    fireEvent.click(within(headingBtn.parentElement!).getByRole("button", { name: "Pin to dock" }))
    expect(useEditorUIStore.getState().pinnedBlockTypes).toContain("heading")
    expect(onAddBlock).not.toHaveBeenCalled()
  })

  it("shows unpin state for a pinned block and unpins it", async () => {
    useEditorUIStore.getState().setPinnedBlockTypes(["code"])
    render(<BlockPickerPopover onAddBlock={onAddBlock} />)
    fireEvent.click(screen.getByRole("button", { name: "Add Block" }))
    const codeBtn = await screen.findByRole("button", { name: /Code/i })
    fireEvent.click(within(codeBtn.parentElement!).getByRole("button", { name: "Unpin from dock" }))
    expect(useEditorUIStore.getState().pinnedBlockTypes).not.toContain("code")
  })

  it("shows the pinned indicator on the pinned block's pin button", async () => {
    useEditorUIStore.getState().setPinnedBlockTypes(["toc"])
    render(<BlockPickerPopover onAddBlock={onAddBlock} />)
    fireEvent.click(screen.getByRole("button", { name: "Add Block" }))
    const tocBtn = await screen.findByRole("button", { name: /TOC/i })
    expect(within(tocBtn.parentElement!).getByRole("button", { name: "Unpin from dock" })).toBeDefined()
  })
})
