import { describe, expect, it, vi } from "vitest"
import { render, screen, fireEvent } from "@testing-library/react"
import { CalloutElementStatic } from "@/editor/features/callout/callout-static"
import { CalloutElement } from "@/editor/features/callout/callout-element"
import { createStaticCalloutKit } from "@/editor/features/callout/callout-static"
import { createInteractiveCalloutKit } from "@/editor/features/callout/callout-element"

const mockEditor = {
  api: {
    findPath: vi.fn(() => [0]),
  },
  tf: {
    setNodes: vi.fn(),
    unsetNodes: vi.fn(),
  },
}

vi.mock("platejs/react", () => ({
  PlateElement: ({ children, className, ...props }: any) => (
    <div data-testid="plate-element" className={className} {...props}>
      {children}
    </div>
  ),
  useEditorRef: () => mockEditor,
}))

vi.mock("platejs/static", () => ({
  SlateElement: ({ children, className, ...props }: any) => (
    <div data-testid="slate-element" className={className} {...props}>
      {children}
    </div>
  ),
}))

vi.mock("@/components/ui/plate/dropdown-menu", () => ({
  DropdownMenu: ({ children }: any) => <div data-testid="dropdown-menu">{children}</div>,
  DropdownMenuTrigger: ({ children }: any) => <>{children}</>,
  DropdownMenuContent: ({ children, className }: any) => (
    <div data-testid="dropdown-content" className={className}>
      {children}
    </div>
  ),
}))

describe("CalloutElementStatic", () => {
  it("renders with Hugeicons icon for default or unspecified icon", () => {
    const { container } = render(
      <CalloutElementStatic
        element={{ type: "callout", children: [{ text: "Static tip" }] } as any}
      >
        <span>Static tip</span>
      </CalloutElementStatic>
    )

    expect(screen.getByText("Static tip")).toBeInTheDocument()
    expect(screen.queryByText("💡")).not.toBeInTheDocument()
    expect(container.querySelector("svg")).toBeInTheDocument()
  })

  it("renders with Hugeicons icon for legacy emoji", () => {
    const { container } = render(
      <CalloutElementStatic
        element={{ type: "callout", icon: "⚠️", children: [{ text: "Caution" }] } as any}
      >
        <span>Caution</span>
      </CalloutElementStatic>
    )

    expect(screen.getByText("Caution")).toBeInTheDocument()
    expect(screen.queryByText("⚠️")).not.toBeInTheDocument()
    expect(container.querySelector("svg")).toBeInTheDocument()
  })

  it("renders with Hugeicons icon for semantic icon ID", () => {
    const { container } = render(
      <CalloutElementStatic
        element={{ type: "callout", icon: "check", children: [{ text: "Done" }] } as any}
      >
        <span>Done</span>
      </CalloutElementStatic>
    )

    expect(screen.getByText("Done")).toBeInTheDocument()
    expect(screen.queryByText("check")).not.toBeInTheDocument()
    expect(container.querySelector("svg")).toBeInTheDocument()
  })
})

describe("callout Plate factories", () => {
  it("derive one runtime binding for each editor surface", () => {
    expect(createInteractiveCalloutKit()).toHaveLength(1)
    expect(createStaticCalloutKit()).toHaveLength(1)
  })
})

describe("CalloutElement", () => {
  it("renders trigger button with Hugeicons icon and allows selecting a new icon", () => {
    const element = { type: "callout", icon: "flame", children: [{ text: "Hot tip" }] } as any

    const { container } = render(
      <CalloutElement
        editor={mockEditor as any}
        element={element}
      >
        <span>Hot tip</span>
      </CalloutElement>
    )

    expect(screen.getByText("Hot tip")).toBeInTheDocument()
    expect(screen.queryByText("🔥")).not.toBeInTheDocument()

    const trigger = screen.getByRole("button", { name: "Change callout style or icon" })
    expect(trigger).toBeInTheDocument()
    expect(container.querySelector("svg")).toBeInTheDocument()

    // Find the warning icon button in the dropdown content
    const warningBtn = screen.getByRole("button", { name: "Warning / Caution" })
    expect(warningBtn).toBeInTheDocument()

    fireEvent.click(warningBtn)
    expect(mockEditor.tf.setNodes).toHaveBeenCalledWith({ icon: "warning" }, { at: [0] })
  })

  it("sets a style's color and its usual icon together, dropping a custom fill", () => {
    const element = { type: "callout", icon: "note", backgroundColor: "#ffeeaa", children: [{ text: "Careful" }] } as any
    render(<CalloutElement editor={mockEditor as any} element={element}><span>Careful</span></CalloutElement>)
    fireEvent.click(screen.getByRole("button", { name: "Warning" }))
    expect(mockEditor.tf.setNodes).toHaveBeenCalledWith({ variant: "warning", icon: "warning" }, { at: [0] })
    expect(mockEditor.tf.unsetNodes).toHaveBeenCalledWith("backgroundColor", { at: [0] })
  })

  it("colors a callout with no style by its icon, on the page and in print", () => {
    const { container } = render(<CalloutElement editor={mockEditor as any} element={{ type: "callout", icon: "⚠️", children: [{ text: "x" }] } as any}><span>x</span></CalloutElement>)
    expect((container.firstElementChild as HTMLElement).style.borderLeftColor).toContain("--ul-callout-warning-accent")
  })

  it("handles legacy emojis seamlessly in active state resolution", () => {
    const element = { type: "callout", icon: "📌", children: [{ text: "Pinned" }] } as any

    render(
      <CalloutElement
        editor={mockEditor as any}
        element={element}
      >
        <span>Pinned</span>
      </CalloutElement>
    )

    const pinBtn = screen.getByRole("button", { name: "Pinned" })
    expect(pinBtn).toBeInTheDocument()
    expect(pinBtn.className).toContain("bg-accent")
  })
})
