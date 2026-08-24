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
import { BlockSettings } from "./block-shell"
import { useEditorUIStore } from "@/lib/editor-ui-store"
import { useActiveBlockActions } from "./active-block-actions"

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
    onScrollActivate: vi.fn(),
    onMove: vi.fn(),
    onDuplicate: vi.fn(),
    onDelete: vi.fn(),
    onInsertAfter: vi.fn(),
    onSelect: vi.fn(),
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
  it("renders unified block types as persistent editors", () => {
    render(<DocumentCanvas {...props()} />)
    const editors = screen.getAllByTestId("block-editor")
    expect(editors).toHaveLength(3)
    expect(editors[0]).toHaveAttribute("data-block-id", "intro")
    expect(editors[1]).toHaveAttribute("data-block-id", "diagram")
    expect(editors[2]).toHaveAttribute("data-block-id", "outro")
    // Mermaid is a unified type now: it never swaps to a preview row.
    expect(screen.queryByRole("button", { name: /Edit Mermaid Diagram, block 2 of 3/i })).not.toBeInTheDocument()
  })

  it("shows the empty state when there are no blocks", () => {
    const onAddFirstBlock = vi.fn()
    render(<DocumentCanvas {...props({ blocks: [], activeBlockId: null, onAddFirstBlock })} />)
    fireEvent.click(screen.getByRole("button", { name: "Add text block" }))
    expect(onAddFirstBlock).toHaveBeenCalledTimes(1)
  })

  it("renders every block as a persistent editor with no preview rows", () => {
    const blocks = [...props().blocks, block("contents", "appendix", { title: "Contents" })]
    render(<DocumentCanvas {...props({ blocks })} />)

    expect(screen.queryByRole("button", { name: /Edit Contents/i })).not.toBeInTheDocument()
    expect(screen.getAllByTestId("block-editor")).toHaveLength(4)
  })

  it("renders persistent editors for math, code, tables and charts", () => {
    const blocks = [
      block("m", "math", { equation: "x^2" }),
      block("c", "code", { code: "print(1)" }),
      block("t", "table", { headers: ["A"], rows: [["1"]] }),
      block("q", "blockquote", { quote: "Stay hungry" }),
      block("hr", "hr", {}),
    ]
    render(<DocumentCanvas {...props({ blocks, activeBlockId: null })} />)
    // Every type renders its editor persistently — there is no preview DOM.
    const editors = screen.getAllByTestId("block-editor")
    expect(editors.map((editor) => editor.getAttribute("data-block-id"))).toEqual(["m", "c", "t", "q", "hr"])
    expect(screen.queryByText("x^2")).not.toBeInTheDocument()
  })

  it("exposes registered block settings through the block actions menu", () => {
    const renderEditor = (b: any) => (
      <div data-testid="block-editor" data-block-id={b.id}>
        <BlockSettings>
          <div data-testid="block-settings-content">Section settings</div>
        </BlockSettings>
      </div>
    )
    render(<DocumentCanvas {...props({ renderEditor })} />)
    const triggers = screen.getAllByRole("button", { name: /Actions for Intro/i })
    fireEvent.click(triggers[0])
    const settingsItem = screen.getByText(/Settings…/i)
    fireEvent.click(settingsItem)
    expect(screen.getByTestId("block-settings-content")).toBeInTheDocument()
  })

  it("selects a block when its body is clicked but not when its chrome is", () => {
    const onSelect = vi.fn()
    render(<DocumentCanvas {...props({ onSelect })} />)
    const rows = document.querySelectorAll("[data-canvas-block-id]")

    fireEvent.click(rows[0])
    expect(onSelect).toHaveBeenCalledWith("intro")

    // Gutter/menu buttons must not re-select the block.
    onSelect.mockClear()
    const button = rows[1].querySelector("button")
    expect(button).not.toBeNull()
    fireEvent.click(button!)
    expect(onSelect).not.toHaveBeenCalled()
  })

  it("passes splitCurrentBlock and mergeWithPreviousBlock down to active block actions", () => {
    const onSplitBlock = vi.fn()
    const onMergeBlock = vi.fn()
    const capturedActions: Record<string, any> = {}

    function TestEditor({ blockId }: { blockId: string }) {
      const activeActions = useActiveBlockActions()
      capturedActions[blockId] = activeActions
      return <div data-testid={`test-editor-${blockId}`} />
    }

    render(
      <DocumentCanvas
        {...props({
          onSplitBlock,
          onMergeBlock,
          renderEditor: (b) => <TestEditor blockId={b.id} />,
        })}
      />,
    )

    expect(capturedActions.intro).toBeDefined()
    expect(typeof capturedActions.intro.splitCurrentBlock).toBe("function")
    expect(typeof capturedActions.intro.mergeWithPreviousBlock).toBe("function")

    capturedActions.intro.splitCurrentBlock("Hello", "World", "paragraph")
    expect(onSplitBlock).toHaveBeenCalledWith("intro", "Hello", "World", "paragraph")

    capturedActions.intro.mergeWithPreviousBlock("Hello World")
    expect(onMergeBlock).toHaveBeenCalledWith("intro", "Hello World")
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

    it("never scrolls back when spy activations commit out of order during a fast sweep", async () => {
      const scrollIntoView = vi.fn()
      Element.prototype.scrollIntoView = scrollIntoView
      const onScrollActivate = vi.fn()
      stubRowTops({ intro: -1400, diagram: -800, outro: 300 })
      const { container, rerender } = render(<DocumentCanvas {...props({ onScrollActivate })} />)
      const scroller = container.querySelector(".overflow-y-auto") as HTMLElement

      // First sweep frame: the spy targets "diagram".
      act(() => {
        fireEvent.scroll(scroller)
      })
      await waitFor(() => expect(onScrollActivate).toHaveBeenCalledWith("diagram"))

      // The scroll continues and the spy fires a newer target before React
      // commits/consumes the "diagram" activation (main-thread lag).
      stubRowTops({ intro: -1400, diagram: -800, outro: -200 })
      act(() => {
        fireEvent.scroll(scroller)
      })
      await waitFor(() => expect(onScrollActivate).toHaveBeenCalledWith("outro"))

      // The lagged commit of the earlier target now lands. It must still be
      // recognized as a spy activation — otherwise the panel would smooth-
      // scroll back to a block the user has already scrolled past.
      rerender(<DocumentCanvas {...props({ onScrollActivate, activeBlockId: "diagram" })} />)
      rerender(<DocumentCanvas {...props({ onScrollActivate, activeBlockId: "outro" })} />)
      expect(scrollIntoView).not.toHaveBeenCalled()
    })
  })

  it("inserts a new paragraph when clicking in the empty space below blocks", () => {
    const onInsertAfter = vi.fn()
    const { container } = render(<DocumentCanvas {...props({ onInsertAfter })} />)
    const scroller = container.querySelector(".overflow-y-auto") as HTMLElement
    fireEvent.click(scroller)
    expect(onInsertAfter).toHaveBeenCalledWith("outro", "paragraph")
  })
})
