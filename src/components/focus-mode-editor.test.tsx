import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { FocusModeEditor, type FocusModeEditorProps } from "./focus-mode-editor"
import type { Block } from "@/types/block"

const blocks: Block[] = [
  { id: "intro", type: "section", name: "Introduction", data: { heading: "Introduction", content: "Welcome to the document.", level: 1 } },
  { id: "code", type: "code", name: "Example", data: { language: "ts", code: "const answer = 42" } },
]

function props(overrides: Partial<FocusModeEditorProps> = {}): FocusModeEditorProps {
  return {
    blocks,
    activeBlockId: "intro",
    title: "Project brief",
    saveStatus: "saved",
    canUndo: true,
    canRedo: false,
    onTitleChange: vi.fn(),
    onSelect: vi.fn(),
    onMove: vi.fn(),
    onDuplicate: vi.fn(),
    onDelete: vi.fn(),
    onInsertAfter: vi.fn(),
    onAddFirstBlock: vi.fn(),
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    onOpenPreview: vi.fn(),
    onExit: vi.fn(),
    renderEditor: (block) => <div data-testid={`editor-${block.id}`}>Editing {block.id}</div>,
    ...overrides,
  }
}

describe("FocusModeEditor", () => {
  it("renders one active editor and document-like previews for other blocks", () => {
    render(<FocusModeEditor {...props()} />)

    expect(screen.getByRole("region", { name: "Focus mode editor" })).toBeInTheDocument()
    expect(screen.getByTestId("editor-intro")).toBeInTheDocument()
    expect(screen.queryByTestId("editor-code")).not.toBeInTheDocument()
    expect(screen.getByText("const answer = 42")).toBeInTheDocument()
    expect(screen.getByText("Saved")).toBeInTheDocument()
  })

  it("selects a preview and exposes explicit exit and history controls", () => {
    const onSelect = vi.fn()
    const onExit = vi.fn()
    const onUndo = vi.fn()
    const onOpenPreview = vi.fn()
    render(<FocusModeEditor {...props({ onSelect, onExit, onUndo, onOpenPreview })} />)

    fireEvent.click(screen.getByRole("button", { name: /Edit Example, block 2 of 2/i }))
    fireEvent.click(screen.getByRole("button", { name: "Undo" }))
    fireEvent.click(screen.getByRole("button", { name: "Open PDF preview" }))
    fireEvent.click(screen.getByRole("button", { name: "Exit focus mode" }))

    expect(onSelect).toHaveBeenCalledWith("code")
    expect(onUndo).toHaveBeenCalledTimes(1)
    expect(onOpenPreview).toHaveBeenCalledTimes(1)
    expect(onExit).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("button", { name: "Redo" })).toBeDisabled()
  })

  it("exposes keyboard-reachable structural actions for every block", () => {
    const onMove = vi.fn()
    render(<FocusModeEditor {...props({ onMove })} />)

    fireEvent.click(screen.getByRole("button", { name: "Actions for Introduction, block 1 of 2" }))
    fireEvent.click(screen.getByRole("menuitem", { name: "Move down" }))

    expect(onMove).toHaveBeenCalledWith("intro", 1)
  })

  it("limits the title and provides a first-block action for an empty document", () => {
    const onTitleChange = vi.fn()
    const onAddFirstBlock = vi.fn()
    render(<FocusModeEditor {...props({ blocks: [], activeBlockId: null, onTitleChange, onAddFirstBlock })} />)

    fireEvent.change(screen.getByRole("textbox", { name: "Document title" }), { target: { value: "x".repeat(140) } })
    fireEvent.click(screen.getByRole("button", { name: /Add text block/i }))

    expect(onTitleChange).toHaveBeenCalledWith("x".repeat(100))
    expect(onAddFirstBlock).toHaveBeenCalledTimes(1)
    expect(screen.getByText(/type \/ on an empty line/i)).toBeInTheDocument()
  })

  it("inserts after a block from the visible mobile affordance", () => {
    const onInsertAfter = vi.fn()
    render(<FocusModeEditor {...props({ onInsertAfter })} />)

    fireEvent.click(screen.getAllByRole("button", { name: "Add below" })[0])
    expect(onInsertAfter).toHaveBeenCalledWith("intro")
  })
})
