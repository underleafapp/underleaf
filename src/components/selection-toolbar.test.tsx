import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react"

vi.mock("@/components/inline-ai", () => ({
  useInlineAiRun: () => ({
    loading: null,
    run: vi.fn(async (_action: string, opts: { text: string }) => ({ result: `${opts.text} (improved)` })),
  }),
  InlineAiDiffReview: ({ proposed, onAccept }: { proposed: string; onAccept: () => void }) => (
    <div data-testid="ai-diff">
      <span>{proposed}</span>
      <button type="button" data-testid="ai-accept" onClick={onAccept}>Accept</button>
    </div>
  ),
}))

import { SelectionToolbar } from "./selection-toolbar"

function createMockEditor({ focused, empty }: { focused: boolean; empty: boolean }) {
  const run = vi.fn()
  const focus = vi.fn(() => chain)
  const toggleBold = vi.fn(() => ({ run }))
  const insertContentAt = vi.fn(() => ({ run }))
  const chain: Record<string, ReturnType<typeof vi.fn>> = {} as never
  chain.focus = focus
  chain.toggleBold = toggleBold
  chain.insertContentAt = insertContentAt
  return {
    isDestroyed: false,
    isFocused: focused,
    isActive: vi.fn(() => false),
    state: {
      selection: { empty, from: 2, to: 7 },
      doc: {
        textBetween: vi.fn(() => "selected text"),
        content: { size: 100 },
      },
    },
    view: {
      coordsAtPos: vi.fn((pos: number) => ({ left: pos * 10, right: pos * 10 + 4, top: 100, bottom: 120 })),
    },
    chain: vi.fn(() => chain),
    on: vi.fn(),
    off: vi.fn(),
  }
}

beforeEach(() => {
  vi.stubGlobal("prompt", vi.fn())
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("SelectionToolbar", () => {
  it("renders nothing when the selection is collapsed", () => {
    const editor = createMockEditor({ focused: true, empty: true })
    const { container } = render(<SelectionToolbar editor={editor as never} />)
    expect(container.firstChild).toBeNull()
    expect(screen.queryByRole("toolbar")).toBeNull()
  })

  it("shows formatting controls for a non-empty selection", () => {
    const editor = createMockEditor({ focused: true, empty: false })
    render(<SelectionToolbar editor={editor as never} />)
    expect(screen.getByRole("toolbar", { name: "Text formatting" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Bold" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Italic" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Add link" })).toBeInTheDocument()
  })

  it("hides when the editor loses focus", () => {
    const editor = createMockEditor({ focused: false, empty: false })
    const { container } = render(<SelectionToolbar editor={editor as never} />)
    expect(container.firstChild).toBeNull()
  })

  it("runs the bold command without losing the selection", () => {
    const editor = createMockEditor({ focused: true, empty: false })
    render(<SelectionToolbar editor={editor as never} />)
    fireEvent.mouseDown(screen.getByRole("button", { name: "Bold" }))
    fireEvent.click(screen.getByRole("button", { name: "Bold" }))
    expect(editor.chain).toHaveBeenCalled()
    expect(editor.chain().toggleBold).toHaveBeenCalled()
  })

  it("prompts for a URL when adding a link", () => {
    const editor = createMockEditor({ focused: true, empty: false })
    render(<SelectionToolbar editor={editor as never} />)
    fireEvent.click(screen.getByRole("button", { name: "Add link" }))
    expect(prompt).toHaveBeenCalledWith("Enter URL:")
  })

  it("opens the AI panel and applies the accepted proposal to the selection", async () => {
    const editor = createMockEditor({ focused: true, empty: false })
    render(<SelectionToolbar editor={editor as never} />)
    fireEvent.click(screen.getByRole("button", { name: "AI actions" }))
    expect(screen.getByTestId("selection-ai-panel")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: /Rewrite/ }))
    await waitFor(() => expect(screen.getByTestId("ai-diff")).toBeInTheDocument())

    fireEvent.click(screen.getByTestId("ai-accept"))
    await waitFor(() => expect(screen.queryByTestId("selection-ai-panel")).not.toBeInTheDocument())
    expect(editor.chain().insertContentAt).toHaveBeenCalledWith({ from: 2, to: 7 }, "selected text (improved)")
  })
})
