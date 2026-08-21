import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, fireEvent, cleanup, waitFor, act } from "@testing-library/react"

vi.mock("@/components/block-picker-popover", () => ({
  BlockPickerContent: ({ onAdd, onClose }: any) => (
    <div data-testid="block-picker-content">
      <button type="button" onClick={() => { onAdd("section"); onClose() }}>Section</button>
    </div>
  ),
}))

vi.mock("@/lib/document-stats", () => ({
  countDocumentWords: vi.fn(() => 42),
}))

vi.mock("@/components/block-editor", () => ({
  BlockEditor: ({ block }: any) => <div data-testid="block-editor" data-block-id={block.id} />,
}))

import { DocumentCanvas, type DocumentCanvasProps } from "./document-canvas"
import { useEditorUIStore } from "@/lib/editor-ui-store"

function block(id: string, type = "section", data: Record<string, unknown> = {}): any {
  return { id, type, name: undefined, data }
}

function props(overrides: Partial<DocumentCanvasProps> = {}): DocumentCanvasProps {
  const blocks = [
    block("intro", "section", { heading: "Intro", content: "Hello world" }),
    block("diagram", "mermaid", { source: "flowchart TD\n A --> B" }),
    block("outro", "section", { heading: "Outro", content: "" }),
  ]
  return {
    blocks,
    activeBlockId: "intro",
    title: "Doc",
    onTitleChange: vi.fn(),
    onActivate: vi.fn(),
    onScrollActivate: vi.fn(),
    onMove: vi.fn(),
    onDuplicate: vi.fn(),
    onDelete: vi.fn(),
    onInsertAfter: vi.fn(),
    onReorder: vi.fn(),
    onDeleteEmpty: vi.fn(),
    onAddFirstBlock: vi.fn(),
    renderEditor: (b: any) => <div data-testid="block-editor" data-block-id={b.id} />,
    ...overrides,
  }
}

beforeEach(() => {
  useEditorUIStore.setState({ pinnedBlockTypes: [] })
})

afterEach(() => {
  cleanup()
})

describe("DocumentCanvas", () => {
  it("renders the active block as an editor and the rest as previews", () => {
    render(<DocumentCanvas {...props()} />)
    expect(screen.getByTestId("block-editor")).toHaveAttribute("data-block-id", "intro")
    expect(screen.getByRole("button", { name: /Edit Mermaid Diagram, block 2 of 3/i })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Edit Outro, block 3 of 3/i })).toBeInTheDocument()
    expect(screen.getByDisplayValue("Doc")).toBeInTheDocument()
  })

  it("shows the empty state when there are no blocks", () => {
    const onAddFirstBlock = vi.fn()
    render(<DocumentCanvas {...props({ blocks: [], activeBlockId: null, onAddFirstBlock })} />)
    fireEvent.click(screen.getByRole("button", { name: "Add text block" }))
    expect(onAddFirstBlock).toHaveBeenCalledTimes(1)
  })

  it("activates a preview on click and keyboard", () => {
    const onActivate = vi.fn()
    render(<DocumentCanvas {...props({ onActivate })} />)

    fireEvent.click(screen.getByRole("button", { name: /Edit Outro/i }))
    expect(onActivate).toHaveBeenCalledWith("outro")

    const row = screen.getByRole("button", { name: /Edit Mermaid Diagram/i })
    fireEvent.keyDown(row, { key: "Enter" })
    expect(onActivate).toHaveBeenCalledWith("diagram")
  })

  it("renders rich previews for math, code, tables and charts", () => {
    const blocks = [
      block("m", "math", { equation: "x^2" }),
      block("c", "code", { code: "print(1)" }),
      block("t", "table", { headers: ["A"], rows: [["1"]] }),
      block("q", "blockquote", { quote: "Stay hungry" }),
      block("hr", "hr", {}),
    ]
    render(<DocumentCanvas {...props({ blocks, activeBlockId: null })} />)
    // Math previews fall back to the raw equation while compiling.
    expect(screen.getByText("x^2")).toBeInTheDocument()
    expect(screen.getByText("print(1)")).toBeInTheDocument()
    expect(screen.getByText("A")).toBeInTheDocument()
    // Block quotes without a resolvable title fall back to the type name.
    expect(screen.getByText("Block Quote")).toBeInTheDocument()
  })

  it("updates the document title through the canvas input", () => {
    const onTitleChange = vi.fn()
    render(<DocumentCanvas {...props({ onTitleChange })} />)
    fireEvent.change(screen.getByLabelText("Document title"), { target: { value: "New Title" } })
    expect(onTitleChange).toHaveBeenCalledWith("New Title")
  })

  describe("scroll spy", () => {
    const originalGetBoundingClientRect = Element.prototype.getBoundingClientRect
    const originalScrollIntoView = Element.prototype.scrollIntoView

    afterEach(() => {
      Element.prototype.getBoundingClientRect = originalGetBoundingClientRect
      Element.prototype.scrollIntoView = originalScrollIntoView
    })

    function stubRowTops(tops: Record<string, number>) {
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
        const id = this.getAttribute("data-canvas-block-id")
        if (!id) return originalGetBoundingClientRect.call(this)
        const top = tops[id] ?? 0
        return {
          top,
          bottom: top + 200,
          height: 200,
          left: 0,
          right: 600,
          width: 600,
          x: 0,
          y: top,
          toJSON: () => ({}),
        } as DOMRect
      })
    }

    it("activates the last block above the threshold while scrolling", async () => {
      const onScrollActivate = vi.fn()
      stubRowTops({ intro: -400, diagram: -100, outro: 900 })
      const { container } = render(<DocumentCanvas {...props({ onScrollActivate })} />)
      const scroller = container.querySelector(".overflow-y-auto") as HTMLElement
      expect(scroller).not.toBeNull()

      act(() => {
        fireEvent.scroll(scroller)
      })

      await waitFor(() => {
        expect(onScrollActivate).toHaveBeenCalledWith("diagram")
      })
      expect(onScrollActivate).not.toHaveBeenCalledWith("intro")
    })

    it("keeps the first block when everything sits below the threshold", async () => {
      const onScrollActivate = vi.fn()
      stubRowTops({ intro: 500, diagram: 700, outro: 900 })
      const { container } = render(<DocumentCanvas {...props({ onScrollActivate })} />)
      const scroller = container.querySelector(".overflow-y-auto") as HTMLElement

      act(() => {
        fireEvent.scroll(scroller)
      })

      // The fallback target equals the already-active block: no activation fires.
      expect(onScrollActivate).not.toHaveBeenCalled()
    })

    it("suppresses scroll-spy while a programmatic activation scrolls into view", async () => {
      const scrollIntoView = vi.fn()
      Element.prototype.scrollIntoView = scrollIntoView
      stubRowTops({ intro: -800, diagram: 100, outro: 900 })
      const onScrollActivate = vi.fn()
      const { container, rerender } = render(
        <DocumentCanvas {...props({ onScrollActivate })} />,
      )
      const scroller = container.querySelector(".overflow-y-auto") as HTMLElement

      // External activation (sidebar click) → programmatic scroll + suppression.
      rerender(<DocumentCanvas {...props({ onScrollActivate, activeBlockId: "outro" })} />)
      await waitFor(() => expect(scrollIntoView).toHaveBeenCalled())

      const callsBefore = onScrollActivate.mock.calls.length
      act(() => {
        fireEvent.scroll(scroller)
      })
      // Still within the settle window: no spy-driven activation.
      expect(onScrollActivate.mock.calls.length).toBe(callsBefore)
    })
  })
})
