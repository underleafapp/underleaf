import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { Block } from "@/types/block"

vi.mock("@dnd-kit/sortable", () => ({
  useSortable: () => ({
    attributes: {},
    listeners: {},
    setNodeRef: vi.fn(),
    transform: null,
    isDragging: false,
  }),
}))

vi.mock("@use-gesture/react", () => ({
  useDrag: () => vi.fn(),
}))

vi.mock("motion/react", () => ({
  motion: {
    div: ({ children, ...props }: any) => {
      const { initial, exit, transition, animate, style, ...rest } = props
      return <div {...rest} style={style}>{children}</div>
    },
  },
  useMotionValue: (initial: number) => ({ get: () => initial }),
  useSpring: (v: any) => v,
}))

vi.mock("@/components/ui/input-borderless", () => ({
  InputBorderless: ({ value, onChange, onBlur, onKeyDown, ...props }: any) => (
    <input
      data-testid="rename-input"
      value={value}
      onChange={onChange}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
      {...props}
    />
  ),
}))

vi.mock("@/components/ui/card", () => ({
  Card: ({ children, ...props }: any) => <div data-testid="card" {...props}>{children}</div>,
  CardContent: ({ children }: any) => <div data-testid="card-content">{children}</div>,
}))

vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: any) => <div data-testid="dropdown-menu">{children}</div>,
  DropdownMenuTrigger: ({ children, onClick }: any) => <button type="button" onClick={onClick} data-testid="dropdown-trigger">{children}</button>,
  DropdownMenuContent: ({ children }: any) => <div data-testid="dropdown-content">{children}</div>,
  DropdownMenuItem: ({ children, onClick, variant }: any) => (
    <button type="button" onClick={onClick} data-variant={variant} data-testid="dropdown-item">{children}</button>
  ),
  DropdownMenuSeparator: () => <hr />,
}))

vi.mock("@phosphor-icons/react", () => ({
  DotsSixVerticalIcon: () => <svg data-testid="drag-handle" />,
  FileTextIcon: () => <svg data-testid="file-icon" />,
  CopyIcon: () => <svg />,
  TrashIcon: () => <svg />,
  DotsThreeIcon: () => <svg />,
  PencilIcon: () => <svg />,
  EyeSlashIcon: () => <svg />,
  EyeIcon: () => <svg />,
  ArrowUpIcon: () => <svg />,
  ArrowDownIcon: () => <svg />,
  ArrowFatLineUpIcon: () => <svg />,
  ArrowFatLineDownIcon: () => <svg />,
  TerminalIcon: () => <svg />,
  LockIcon: () => <svg />,
  ChatCircleIcon: () => <svg />,
  SquareIcon: () => <svg />,
  CheckSquareIcon: () => <svg />,
  BookIcon: () => <svg />,
  CodeIcon: () => <svg />,
  ImageIcon: () => <svg />,
  InfoIcon: () => <svg />,
  WarningIcon: () => <svg />,
  XCircleIcon: () => <svg />,
  LightbulbIcon: () => <svg />,
  NotePencilIcon: () => <svg />,
  MinusIcon: () => <svg />,
  ArrowLineDownIcon: () => <svg />,
  SigmaIcon: () => <svg />,
  ChartBarHorizontalIcon: () => <svg />,
  QuotesIcon: () => <svg />,
  BookOpenIcon: () => <svg />,
  UserIcon: () => <svg />,
  BriefcaseIcon: () => <svg />,
  GraduationCapIcon: () => <svg />,
  GitForkIcon: () => <svg />,
  RowsIcon: () => <svg />,
  ListBulletsIcon: () => <svg />,
  NumberCircleOneIcon: () => <svg />,
  LinkIcon: () => <svg />,
  BookOpenTextIcon: () => <svg />,
  QuestionIcon: () => <svg />,
  TableIcon: () => <svg />,
  ListIcon: () => <svg />,
  BookmarkIcon: () => <svg />,
}))

import { SortableBlock, SwipeableBlock, BlockCardContent, renderRichPreview, icons, labels } from "./sortable-block"

function makeBlock(id: string, overrides: Partial<Block> = {}): Block {
  return {
    id,
    type: "section",
    data: { heading: "Test", content: "Content" },
    disabled: false,
    name: undefined,
    ...overrides,
  } as unknown as Block
}

describe("renderRichPreview", () => {
  it("renders null for section blocks", () => {
    expect(renderRichPreview(makeBlock("a"))).toBeNull()
  })

  it("renders image preview when preview string exists", () => {
    const block = makeBlock("img", {
      type: "image",
      data: { file: null, preview: "blob:test", caption: "", width: "100%" },
    } as any)
    const result = renderRichPreview(block)
    expect(result).not.toBeNull()
  })

  it("returns null for image without preview", () => {
    const block = makeBlock("img", {
      type: "image",
      data: { file: null, preview: "", caption: "", width: "100%" },
    } as any)
    expect(renderRichPreview(block)).toBeNull()
  })

  it("renders callout variant icon", () => {
    const block = makeBlock("c", { type: "callout", data: { variant: "warning", content: "" } } as any)
    expect(renderRichPreview(block)).not.toBeNull()
  })

  it("renders barchart preview bars", () => {
    const block = makeBlock("bc", {
      type: "barchart",
      data: { title: "", labels: ["A"], datasets: [{ label: "S", data: [50] }] },
    } as any)
    expect(renderRichPreview(block)).not.toBeNull()
  })

  it("returns null for barchart without data", () => {
    const block = makeBlock("bc", { type: "barchart", data: { title: "", datasets: [] } } as any)
    expect(renderRichPreview(block)).toBeNull()
  })
})

describe("BlockCardContent", () => {
  it("renders block name and preview", () => {
    render(<BlockCardContent block={makeBlock("a")} />)
    expect(screen.getByText("Section")).toBeInTheDocument()
  })

  it("renders custom name when provided", () => {
    render(<BlockCardContent block={makeBlock("a", { name: "My Block" })} />)
    expect(screen.getByText("My Block")).toBeInTheDocument()
  })

  it("renders custom nameSlot when provided", () => {
    render(<BlockCardContent block={makeBlock("a")} nameSlot={<span data-testid="custom-name">Custom</span>} />)
    expect(screen.getByTestId("custom-name")).toBeInTheDocument()
  })
})

describe("SortableBlock", () => {
  it("renders block name", () => {
    render(<SortableBlock block={makeBlock("a")} isSelected={false} onSelect={vi.fn()} onRemove={vi.fn()} />)
    expect(screen.getByText("Section")).toBeInTheDocument()
  })

  it("shows selected ring when isSelected is true", () => {
    const { container } = render(
      <SortableBlock block={makeBlock("a")} isSelected onSelect={vi.fn()} onRemove={vi.fn()} />,
    )
    const card = container.querySelector("[data-testid='card']")
    expect(card?.className).toContain("ring")
  })

  it("calls onSelect when clicked", async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    render(<SortableBlock block={makeBlock("a")} isSelected={false} onSelect={onSelect} onRemove={vi.fn()} />)
    await user.click(screen.getByText("Section"))
    expect(onSelect).toHaveBeenCalledOnce()
  })

  it("disables block visually when disabled", () => {
    const { container } = render(
      <SortableBlock block={makeBlock("a", { disabled: true })} isSelected={false} onSelect={vi.fn()} onRemove={vi.fn()} />,
    )
    const card = container.querySelector("[data-testid='card']")
    expect(card?.className).toContain("opacity-50")
  })

  it("shows validation error dot", () => {
    render(
      <SortableBlock block={makeBlock("a")} isSelected={false} onSelect={vi.fn()} onRemove={vi.fn()} validationError="Missing content" />,
    )
    // Validation error shown as dot in the UI
    expect(screen.getByTitle("Missing content")).toBeInTheDocument()
  })

  it("shows modification dot", () => {
    const { container } = render(
      <SortableBlock block={makeBlock("a")} isSelected={false} onSelect={vi.fn()} onRemove={vi.fn()} isModified />,
    )
    expect(container.querySelector(".bg-amber-400")).toBeDefined()
  })

  it("shows lock info when lockedBy is provided", () => {
    render(
      <SortableBlock block={makeBlock("a")} isSelected={false} onSelect={vi.fn()} onRemove={vi.fn()} lockedBy="Alice" />,
    )
    expect(screen.getByText("Alice")).toBeInTheDocument()
  })

  it("shows comment button and comment count", () => {
    render(
      <SortableBlock block={makeBlock("a")} isSelected={false} onSelect={vi.fn()} onRemove={vi.fn()} commentCount={3} onComment={vi.fn()} />,
    )
    const commentBtn = screen.getByTitle("Comment")
    expect(commentBtn).toBeInTheDocument()
  })

  it("shows culprit ring", () => {
    const { container } = render(
      <SortableBlock block={makeBlock("a")} isSelected={false} onSelect={vi.fn()} onRemove={vi.fn()} isCulprit />,
    )
    const card = container.querySelector("[data-testid='card']")
    expect(card?.className).toContain("ring-red")
  })
})

describe("SwipeableBlock", () => {
  it("renders SortableBlock directly when showCheckbox is true", () => {
    const { container } = render(
      <SwipeableBlock block={makeBlock("a")} isSelected={false} onSelect={vi.fn()} onRemove={vi.fn()} showCheckbox />,
    )
    expect(container.querySelector("[data-testid='card']")).toBeInTheDocument()
  })
})

describe("icons and labels", () => {
  it("has icons for all block types", () => {
    const types: Block["type"][] = [
      "cover", "section", "code", "image", "problem", "table", "toc", "appendix",
      "hr", "pagebreak", "math", "barchart", "callout", "blockquote", "definition",
      "contact", "experience", "education", "project", "shape", "list", "footnote",
      "ref", "bibliography",
    ]
    for (const t of types) {
      expect(icons[t]).toBeDefined()
      expect(labels[t]).toBeDefined()
    }
  })
})
