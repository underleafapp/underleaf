import { describe, it, expect, vi } from "vitest"
import { render } from "@testing-library/react"
import { getPreview, renderRichPreview, SortableBlock } from "./sortable-block"
import type { Block } from "@/types/block"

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
  useMotionValue: () => ({ get: () => 0 }),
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
    DropdownMenuItem: ({ children, onClick }: any) => <button onClick={onClick}>{children}</button>,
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

  it("shows the image caption or an upload prompt", () => {
    expect(getPreview(block({ caption: "Diagram" }, { type: "image" }))).toBe("Diagram")
    expect(getPreview(block({}, { type: "image" }))).toBe("Upload an image")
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
})
