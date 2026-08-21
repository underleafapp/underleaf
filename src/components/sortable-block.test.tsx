import { describe, it, expect, vi, afterEach } from "vitest"
import { render, screen, fireEvent } from "@testing-library/react"
import type { ComponentProps } from "react"
import { getPreview, renderRichPreview, SortableBlock, SwipeableBlock, BlockCardContent } from "./sortable-block"
import type { Block } from "@/types/block"
import { useEditorUIStore } from "@/lib/editor-ui-store"

vi.mock("@dnd-kit/sortable", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dnd-kit/sortable")>()
  return {
    ...actual,
    useSortable: () => ({ attributes: {}, listeners: {}, setNodeRef: () => {}, transform: null, isDragging: false }),
  }
})

vi.mock("@use-gesture/react", () => ({
  useDrag: () => vi.fn(),
}))

vi.mock("motion/react", () => ({
  motion: { div: ({ children, style }: any) => <div style={style}>{children}</div> },
  useMotionValue: () => ({ get: () => 0, set: vi.fn() }),
  useSpring: (v: any) => v,
}))

const { dropdownMenuCalls } = vi.hoisted(() => ({ dropdownMenuCalls: { current: 0 } }))

vi.mock("@/components/ui/dropdown-menu", () => {
  const DropdownMenu = ({ children }: any) => {
    dropdownMenuCalls.current++
    return <div>{children}</div>
  }
  return {
    DropdownMenu,
    DropdownMenuTrigger: ({ children }: any) => <button>{children}</button>,
    DropdownMenuContent: ({ children }: any) => <div>{children}</div>,
    DropdownMenuItem: ({ children, onClick, disabled }: any) => <button onClick={onClick} disabled={disabled}>{children}</button>,
    DropdownMenuSeparator: () => <hr />,
  }
})

function block(data: Record<string, unknown>, overrides: Partial<Block> = {}): Block {
  return { id: "b1", type: "section", data, ...overrides } as unknown as Block
}

const baseProps = {
  block: block({ heading: "H", content: "C" }),
  isSelected: false,
  onSelect: () => {},
  onRemove: () => {},
}

describe("getPreview", () => {
  it("shows the section heading or a fallback", () => {
    expect(getPreview(block({ heading: "Intro" }))).toBe("Intro")
    expect(getPreview(block({}))).toBe("No heading")
  })

  it("shows the cover title or Untitled", () => {
    expect(getPreview(block({ title: "Thesis" }, { type: "cover" }))).toBe("Thesis")
    expect(getPreview(block({}, { type: "cover" }))).toBe("Untitled")
  })

  it("shows the code language", () => {
    expect(getPreview(block({ language: "rust" }, { type: "code" }))).toBe("rust")
  })

  it("shows the image caption or an empty preview", () => {
    expect(getPreview(block({ caption: "Diagram" }, { type: "image" }))).toBe("Diagram")
    expect(getPreview(block({}, { type: "image" }))).toBe("")
  })

  it("shows the problem number", () => {
    expect(getPreview(block({ number: 3 }, { type: "problem" }))).toBe("Q3")
  })

  it("joins table headers or falls back", () => {
    expect(getPreview(block({ headers: ["A", "B", ""] }, { type: "table" }))).toBe("A, B")
    expect(getPreview(block({ headers: ["", ""] }, { type: "table" }))).toBe("New table")
  })

  it("shows toc and appendix titles", () => {
    expect(getPreview(block({ title: "TOC" }, { type: "toc" }))).toBe("TOC")
    expect(getPreview(block({}, { type: "toc" }))).toBe("Table of Contents")
    expect(getPreview(block({ title: "Appendix A" }, { type: "appendix" }))).toBe("Appendix A")
    expect(getPreview(block({}, { type: "appendix" }))).toBe("Untitled")
  })

  it("handles hr and pagebreak blocks", () => {
    expect(getPreview(block({}, { type: "hr" }))).toBe("")
    expect(getPreview(block({}, { type: "pagebreak" }))).toBe("── Page Break ──")
  })

  it("shows the math equation or a fallback", () => {
    expect(getPreview(block({ equation: "x^2" }, { type: "math" }))).toBe("x^2")
    expect(getPreview(block({}, { type: "math" }))).toBe("New equation")
  })

  it("shows the barchart title, caption, or label count", () => {
    expect(getPreview(block({ title: "Sales" }, { type: "barchart" }))).toBe("Sales")
    expect(getPreview(block({ caption: "2024" }, { type: "barchart" }))).toBe("2024")
    expect(getPreview(block({ labels: ["a", "b"] }, { type: "barchart" }))).toBe("2 labels")
  })

  it("shows the callout variant and content", () => {
    expect(getPreview(block({ variant: "warning", content: "Careful here" }, { type: "callout" }))).toBe("Warning · Careful here")
    expect(getPreview(block({ content: "Careful here" }, { type: "callout" }))).toBe("Careful here")
    expect(getPreview(block({}, { type: "callout" }))).toBe("Empty callout")
  })

  it("shows the blockquote text and citation", () => {
    expect(getPreview(block({ quote: "To be or not to be", citation: "Hamlet" }, { type: "blockquote" }))).toBe("To be or not to be · Hamlet")
    expect(getPreview(block({}, { type: "blockquote" }))).toBe("Empty quote")
  })

  it("shows the definition term and text", () => {
    expect(getPreview(block({ term: "API", definition: "Application interface" }, { type: "definition" }))).toBe("API · Application interface")
    expect(getPreview(block({}, { type: "definition" }))).toBe("New definition")
  })

  it("shows contact info", () => {
    expect(getPreview(block({ name: "Ada" }, { type: "contact" }))).toBe("Ada")
    expect(getPreview(block({ email: "a@b.c" }, { type: "contact" }))).toBe("a@b.c")
    expect(getPreview(block({}, { type: "contact" }))).toBe("Contact info")
  })

  it("shows experience and education summaries", () => {
    expect(getPreview(block({ role: "SWE", company: "Acme" }, { type: "experience" }))).toBe("SWE @ Acme")
    expect(getPreview(block({ company: "Acme" }, { type: "experience" }))).toBe("Acme")
    expect(getPreview(block({}, { type: "experience" }))).toBe("New experience")
    expect(getPreview(block({ degree: "BSc", school: "MIT" }, { type: "education" }))).toBe("BSc @ MIT")
    expect(getPreview(block({ school: "MIT" }, { type: "education" }))).toBe("MIT")
    expect(getPreview(block({ degree: "BSc" }, { type: "education" }))).toBe("BSc")
    expect(getPreview(block({}, { type: "education" }))).toBe("New education")
  })

  it("shows the project name", () => {
    expect(getPreview(block({ name: "talex" }, { type: "project" }))).toBe("talex")
    expect(getPreview(block({}, { type: "project" }))).toBe("New project")
  })

  it("shows shape geometry", () => {
    expect(getPreview(block({ shapeType: "circle", width: "50%" }, { type: "shape" }))).toBe("circle · 50%")
  })

  it("distinguishes ordered and bullet lists", () => {
    expect(getPreview(block({ ordered: true }, { type: "list" }))).toBe("Numbered list")
    expect(getPreview(block({}, { type: "list" }))).toBe("Bullet list")
  })

  it("shows footnote, ref, and bibliography previews", () => {
    expect(getPreview(block({ content: "A note" }, { type: "footnote" }))).toBe("A note")
    expect(getPreview(block({}, { type: "footnote" }))).toBe("New footnote")
    expect(getPreview(block({ target: "sec-2" }, { type: "ref" }))).toBe("→ sec-2")
    expect(getPreview(block({}, { type: "ref" }))).toBe("→ target")
    expect(getPreview(block({ entries: [1, 2, 3] }, { type: "bibliography" }))).toBe("3 entries")
  })
})

describe("renderRichPreview", () => {
  it("renders the image preview thumbnail when preview exists", () => {
    const { container } = render(<>{renderRichPreview(block({ preview: "blob:preview" }, { type: "image" }))}</>)
    const img = container.querySelector("img")
    expect(img).not.toBeNull()
    expect(img!.getAttribute("src")).toBe("blob:preview")
  })

  it("renders the remote image when only imageUrl exists", () => {
    const { container } = render(<>{renderRichPreview(block({ imageUrl: "https://cdn.example/x.png" }, { type: "image" }))}</>)
    const img = container.querySelector("img")
    expect(img).not.toBeNull()
    expect(img!.getAttribute("src")).toBe("https://cdn.example/x.png")
  })

  it("renders nothing for an image without a preview or url", () => {
    const { container } = render(<>{renderRichPreview(block({}, { type: "image" }))}</>)
    expect(container.querySelector("img")).toBeNull()
  })

  it("renders nothing for code and section blocks", () => {
    expect(renderRichPreview(block({ code: "x" }, { type: "code" }))).toBeNull()
    expect(renderRichPreview(block({ heading: "H" }, { type: "section" }))).toBeNull()
  })

  it("renders the variant icon for callouts", () => {
    const { container } = render(<>{renderRichPreview(block({ variant: "tip" }, { type: "callout" }))}</>)
    expect(container.querySelector("svg")).not.toBeNull()
  })

  it("falls back to the default icon for unknown callout variants", () => {
    const { container } = render(<>{renderRichPreview(block({ variant: "loud" }, { type: "callout" }))}</>)
    expect(container.querySelector("svg")).not.toBeNull()
  })

  it("scales barchart bars against the max value with the configured colors", () => {
    const { container } = render(<>{renderRichPreview(block({ datasets: [{ data: [2, 4] }], colors: ["#111111", "#222222"] }, { type: "barchart" }))}</>)
    const bars = container.querySelectorAll("span")
    expect(bars).toHaveLength(2)
    expect((bars[0] as HTMLElement).style.height).toBe("50%")
    expect((bars[1] as HTMLElement).style.height).toBe("100%")
    expect((bars[0] as HTMLElement).style.backgroundColor).toBe("rgb(17, 17, 17)")
    expect((bars[1] as HTMLElement).style.backgroundColor).toBe("rgb(34, 34, 34)")
  })

  it("renders at most five barchart bars", () => {
    const { container } = render(<>{renderRichPreview(block({ datasets: [{ data: [1, 2, 3, 4, 5, 6, 7] }] }, { type: "barchart" }))}</>)
    expect(container.querySelectorAll("span")).toHaveLength(5)
  })

  it("renders nothing for a barchart without data", () => {
    expect(renderRichPreview(block({ datasets: [{ data: [] }] }, { type: "barchart" }))).toBeNull()
  })
})

describe("SortableBlock memo comparator", () => {
  it("skips re-render when only callback identities change", () => {
    dropdownMenuCalls.current = 0
    const { rerender } = render(<SortableBlock {...baseProps} />)
    expect(dropdownMenuCalls.current).toBe(1)
    rerender(<SortableBlock {...baseProps} onSelect={() => {}} onRemove={() => {}} />)
    expect(dropdownMenuCalls.current).toBe(1)
  })

  it("re-renders when block data values change", () => {
    dropdownMenuCalls.current = 0
    const { rerender } = render(<SortableBlock {...baseProps} />)
    rerender(<SortableBlock {...baseProps} block={block({ heading: "H2", content: "C" })} />)
    expect(dropdownMenuCalls.current).toBe(2)
  })

  it("re-renders when a data key is added or removed", () => {
    dropdownMenuCalls.current = 0
    const { rerender } = render(<SortableBlock {...baseProps} />)
    rerender(<SortableBlock {...baseProps} block={block({ heading: "H", content: "C", extra: true })} />)
    expect(dropdownMenuCalls.current).toBe(2)
    rerender(<SortableBlock {...baseProps} block={block({ heading: "H" })} />)
    expect(dropdownMenuCalls.current).toBe(3)
  })

  it("re-renders when the block name or type changes", () => {
    dropdownMenuCalls.current = 0
    const { rerender } = render(<SortableBlock {...baseProps} />)
    expect(dropdownMenuCalls.current).toBe(1)
    dropdownMenuCalls.current = 0
    rerender(<SortableBlock {...baseProps} block={block({ heading: "H", content: "C" }, { name: "Renamed" })} />)
    expect(dropdownMenuCalls.current).toBeGreaterThan(0)
    dropdownMenuCalls.current = 0
    rerender(<SortableBlock {...baseProps} block={block({ heading: "H", content: "C" }, { type: "code", data: { language: "py", code: "" } as any })} />)
    expect(dropdownMenuCalls.current).toBeGreaterThan(0)
  })

  it("re-renders when selection or flag props change", () => {
    dropdownMenuCalls.current = 0
    const { rerender } = render(<SortableBlock {...baseProps} />)
    rerender(<SortableBlock {...baseProps} isSelected />)
    expect(dropdownMenuCalls.current).toBe(2)
    rerender(<SortableBlock {...baseProps} isModified />)
    expect(dropdownMenuCalls.current).toBe(3)
    rerender(<SortableBlock {...baseProps} validationError="bad" />)
    expect(dropdownMenuCalls.current).toBe(4)
    rerender(<SortableBlock {...baseProps} isBeingMultiDragged />)
    expect(dropdownMenuCalls.current).toBe(5)
  })

  it("does not re-render an unchanged sibling when another block changes", () => {
    dropdownMenuCalls.current = 0
    const first = block({ heading: "First", content: "A" }, { id: "first" })
    const second = block({ heading: "Second", content: "B" }, { id: "second" })
    const actions = { select: vi.fn(), remove: vi.fn() }
    const { rerender } = render(
      <>
        <SwipeableBlock block={first} isSelected={false} actions={actions} />
        <SwipeableBlock block={second} isSelected={false} actions={actions} />
      </>,
    )
    expect(dropdownMenuCalls.current).toBe(2)

    rerender(
      <>
        <SwipeableBlock block={block({ heading: "First edited", content: "A" }, { id: "first" })} isSelected={false} actions={actions} />
        <SwipeableBlock block={second} isSelected={false} actions={actions} />
      </>,
    )
    expect(dropdownMenuCalls.current).toBe(3)
  })
})

describe("renderRichPreview image edge cases", () => {
  it("prefers preview over imageUrl when both are present", () => {
    const { container } = render(<>{renderRichPreview(block({ preview: "blob:preview", imageUrl: "https://cdn.example/x.png" }, { type: "image" }))}</>)
    const img = container.querySelector("img")
    expect(img).not.toBeNull()
    expect(img!.getAttribute("src")).toBe("blob:preview")
  })

  it("hides the image element when the image fails to load", () => {
    const { container } = render(<>{renderRichPreview(block({ preview: "blob:preview" }, { type: "image" }))}</>)
    const img = container.querySelector("img")
    expect(img).not.toBeNull()
    fireEvent.error(img!)
    expect((img as HTMLImageElement).style.display).toBe("none")
  })
})

describe("SortableBlock interactions", () => {
  function renderBlock(overrides: Partial<ComponentProps<typeof SortableBlock>> = {}) {
    return render(<SortableBlock {...baseProps} {...overrides} />)
  }

  it("selects the block when the card is clicked", () => {
    const onSelect = vi.fn()
    renderBlock({ onSelect })
    fireEvent.click(screen.getByText("Section"))
    expect(onSelect).toHaveBeenCalledTimes(1)
  })

  it("routes stable actions by block ID", () => {
    const select = vi.fn()
    const remove = vi.fn()
    renderBlock({ onSelect: undefined, onRemove: undefined, actions: { select, remove } })

    fireEvent.click(screen.getByText("Section"))
    fireEvent.click(screen.getByRole("button", { name: "Delete" }))

    expect(select).toHaveBeenCalledWith("b1", expect.any(Object))
    expect(remove).toHaveBeenCalledWith("b1")
  })

  it("removes the block via the menu", () => {
    const onRemove = vi.fn()
    renderBlock({ onRemove })
    fireEvent.click(screen.getByRole("button", { name: "Delete" }))
    expect(onRemove).toHaveBeenCalledTimes(1)
  })

  it("duplicates the block via the menu", () => {
    const onDuplicate = vi.fn()
    renderBlock({ onDuplicate })
    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }))
    expect(onDuplicate).toHaveBeenCalledTimes(1)
  })

  it("disables the block via the menu", () => {
    const onToggleDisabled = vi.fn()
    renderBlock({ onToggleDisabled })
    fireEvent.click(screen.getByRole("button", { name: "Disable" }))
    expect(onToggleDisabled).toHaveBeenCalledTimes(1)
  })

  it("shows Enable in the menu for a disabled block", () => {
    renderBlock({ block: block({ heading: "H" }, { disabled: true }), onToggleDisabled: vi.fn() })
    expect(screen.getByRole("button", { name: "Enable" })).toBeInTheDocument()
  })

  it("dims disabled content without making the card transparent", () => {
    const { container } = renderBlock({ block: block({ heading: "H" }, { disabled: true }) })
    const card = container.querySelector('[data-slot="card"]')!
    const content = card.querySelector('[data-slot="card-content"]')!

    expect(card.className).not.toContain("opacity-50")
    expect(content.className).toContain("opacity-50")
  })

  it("runs a code block from the menu", () => {
    const onRunCodeBlock = vi.fn()
    renderBlock({ block: block({ language: "rust", code: "fn main() {}" }, { type: "code" }), onRunCodeBlock })
    fireEvent.click(screen.getByRole("button", { name: /run in terminal/i }))
    expect(onRunCodeBlock).toHaveBeenCalledWith("fn main() {}", "rust")
  })

  it("exports the block as PNG from the menu", () => {
    const onExportBlock = vi.fn()
    renderBlock({ onExportBlock })
    fireEvent.click(screen.getByRole("button", { name: "Export as PNG" }))
    expect(onExportBlock).toHaveBeenCalledWith(baseProps.block, "png")
  })

  it("exports the block as SVG from the menu", () => {
    const onExportBlock = vi.fn()
    renderBlock({ onExportBlock })
    fireEvent.click(screen.getByRole("button", { name: "Export as SVG" }))
    expect(onExportBlock).toHaveBeenCalledWith(baseProps.block, "svg")
  })

  it("disables SVG export for image blocks", () => {
    const onExportBlock = vi.fn()
    renderBlock({ block: block({ caption: "Photo", width: "100%" }, { type: "image" }), onExportBlock })
    const svgButton = screen.getByRole("button", { name: "Export as SVG" })
    expect(svgButton.hasAttribute("disabled")).toBe(true)
  })

  it("hides export items for document-structural blocks", () => {
    renderBlock({ block: block({}, { type: "pagebreak" }), onExportBlock: vi.fn() })
    expect(screen.queryByRole("button", { name: "Export as PNG" })).not.toBeInTheDocument()
  })

  it("renames the block via the menu and Enter", () => {
    const onRename = vi.fn()
    renderBlock({ onRename })
    fireEvent.click(screen.getByRole("button", { name: "Rename" }))
    const input = screen.getByDisplayValue("Section")
    fireEvent.change(input, { target: { value: "Intro" } })
    fireEvent.keyDown(input, { key: "Enter" })
    expect(onRename).toHaveBeenCalledWith("b1", "Intro")
  })

  it("does not call onRename when the name is unchanged", () => {
    const onRename = vi.fn()
    renderBlock({ block: block({ heading: "H" }, { name: "Named" }), onRename })
    fireEvent.click(screen.getByRole("button", { name: "Rename" }))
    const input = screen.getByDisplayValue("Named")
    fireEvent.change(input, { target: { value: "Named" } })
    fireEvent.keyDown(input, { key: "Enter" })
    expect(onRename).not.toHaveBeenCalled()
  })

  it("reverts the draft name on Escape", () => {
    const onRename = vi.fn()
    renderBlock({ block: block({ heading: "H" }, { name: "Named" }), onRename })
    fireEvent.click(screen.getByRole("button", { name: "Rename" }))
    const input = screen.getByDisplayValue("Named")
    fireEvent.change(input, { target: { value: "Changed" } })
    fireEvent.keyDown(input, { key: "Escape" })
    expect(onRename).not.toHaveBeenCalled()
    expect(screen.getByText("Named")).toBeInTheDocument()
  })

  it("toggles the checkbox when showCheckbox is set", () => {
    const onToggleCheck = vi.fn()
    const { container } = renderBlock({ showCheckbox: true, isChecked: false, onToggleCheck })
    const card = container.querySelector('[data-slot="card"]')!
    fireEvent.click(card.querySelector("button")!)
    expect(onToggleCheck).toHaveBeenCalledTimes(1)
  })

  it("shows selection counts and hides single-block actions in multi-select mode", () => {
    renderBlock({ selectionCount: 2, isInSelection: true, onDuplicate: vi.fn() })
    expect(screen.getByRole("button", { name: "Duplicate (2)" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Delete (2)" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Rename" })).not.toBeInTheDocument()
  })

  it("shows the validation error tooltip", () => {
    renderBlock({ validationError: "too long" })
    expect(screen.getByTitle("too long")).toBeInTheDocument()
  })

  it("shows the modified indicator tooltip", () => {
    renderBlock({ isModified: true })
    expect(screen.getByTitle("Modified since last compile")).toBeInTheDocument()
  })

  it("renders without crashing when the block has no id", () => {
    const { container } = render(<SortableBlock {...baseProps} block={{ type: "section", data: { heading: "X" } } as unknown as Block} />)
    expect(container.querySelector('[data-slot="card"]')).not.toBeNull()
  })

  it("falls back to the type label when the block has no name", () => {
    renderBlock()
    expect(screen.getByText("Section")).toBeInTheDocument()
  })

  it("shows the custom name when the block has one", () => {
    renderBlock({ block: block({ heading: "H" }, { name: "My Section" }) })
    expect(screen.getByText("My Section")).toBeInTheDocument()
  })
})

describe("BlockCardContent icon colors", () => {
  afterEach(() => {
    useEditorUIStore.setState({ showBlockIconColors: true })
  })

  it("colors the section icon when block icon colors are enabled", () => {
    useEditorUIStore.setState({ showBlockIconColors: true })
    const { container } = render(<BlockCardContent block={block({ heading: "H" })} showRichPreview={false} />)
    const icon = Array.from(container.querySelectorAll("svg")).find((s) => (s.getAttribute("class") || "").includes("text-blue-500"))
    expect(icon).not.toBeUndefined()
  })

  it("uses the muted color when block icon colors are disabled", () => {
    useEditorUIStore.setState({ showBlockIconColors: false })
    const { container } = render(<BlockCardContent block={block({ heading: "H" })} showRichPreview={false} />)
    const icon = Array.from(container.querySelectorAll("svg")).find((s) => (s.getAttribute("class") || "").includes("text-muted-foreground"))
    expect(icon).not.toBeUndefined()
    expect(icon!.getAttribute("class")).not.toContain("text-blue-500")
  })
})

describe("SwipeableBlock action buttons", () => {
  it("removes the block via the swipe action button", () => {
    const onRemove = vi.fn()
    const { container } = render(<SwipeableBlock {...baseProps} onRemove={onRemove} />)
    const actions = container.querySelector(".inset-y-0")!
    fireEvent.click(actions.querySelector("button")!)
    expect(onRemove).toHaveBeenCalledTimes(1)
  })

  it("duplicates and disables via the swipe action buttons", () => {
    const onDuplicate = vi.fn()
    const onToggleDisabled = vi.fn()
    const onRemove = vi.fn()
    const { container } = render(<SwipeableBlock {...baseProps} onDuplicate={onDuplicate} onToggleDisabled={onToggleDisabled} onRemove={onRemove} />)
    const actions = container.querySelector(".inset-y-0")!
    const buttons = actions.querySelectorAll("button")
    fireEvent.click(buttons[0])
    expect(onDuplicate).toHaveBeenCalledTimes(1)
    fireEvent.click(buttons[1])
    expect(onToggleDisabled).toHaveBeenCalledTimes(1)
  })

  it("renders the plain SortableBlock when showCheckbox is set", () => {
    const { container } = render(<SwipeableBlock {...baseProps} showCheckbox />)
    expect(container.querySelector(".inset-y-0")).toBeNull()
  })
})
