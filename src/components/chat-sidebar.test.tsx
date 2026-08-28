import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, fireEvent } from "@testing-library/react"
import { ChatSidebar } from "./chat-sidebar"
import { useDocumentStore } from "@/editor/document/store"

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { id: "u1", plan: "free" }, effectiveUserId: "u1" }),
}))

vi.mock("@/components/agent-chat", () => ({
  AgentChat: ({ title, onTitleChange, onBlocksChange }: any) => (
    <div data-testid="agent-chat">
      <span>Chat for {title}</span>
      <button type="button" onClick={() => onTitleChange("Updated Title")}>Rename Title</button>
      <button type="button" onClick={() => onBlocksChange([{ id: "b1", type: "heading", data: { text: "New", level: 1 } }])}>
        Change Blocks
      </button>
    </div>
  ),
}))

describe("ChatSidebar", () => {
  let mockEditor: any

  beforeEach(() => {
    mockEditor = {
      children: [{ id: "n1", type: "h1", children: [{ text: "Initial Header" }] }],
      tf: {
        withoutNormalizing: vi.fn((fn: () => void) => fn()),
        removeNodes: vi.fn(),
        insertNodes: vi.fn(),
      },
    }
    useDocumentStore.setState({
      id: "doc-1",
      title: "My Research Paper",
    })
  })

  it("renders when open and handles close action", () => {
    const onOpenChange = vi.fn()
    render(
      <ChatSidebar
        editor={mockEditor}
        open={true}
        onOpenChange={onOpenChange}
      />
    )

    expect(screen.getByText("AI Assistant")).toBeInTheDocument()
    expect(screen.getByText("My Research Paper")).toBeInTheDocument()
    expect(screen.getByTestId("agent-chat")).toBeInTheDocument()

    const closeBtn = screen.getByLabelText("Close assistant")
    fireEvent.click(closeBtn)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it("bridges title updates from agent to document store", () => {
    render(
      <ChatSidebar
        editor={mockEditor}
        open={true}
        onOpenChange={vi.fn()}
      />
    )

    const renameBtn = screen.getByRole("button", { name: /rename title/i })
    fireEvent.click(renameBtn)
    expect(useDocumentStore.getState().title).toBe("Updated Title")
  })

  it("bridges block changes from agent to plate editor", () => {
    render(
      <ChatSidebar
        editor={mockEditor}
        open={true}
        onOpenChange={vi.fn()}
      />
    )

    const changeBtn = screen.getByRole("button", { name: /change blocks/i })
    fireEvent.click(changeBtn)
    expect(mockEditor.tf.withoutNormalizing).toHaveBeenCalled()
    expect(mockEditor.tf.removeNodes).toHaveBeenCalled()
    expect(mockEditor.tf.insertNodes).toHaveBeenCalled()
  })

  it("renders closed state with width 0 on desktop", () => {
    render(
      <ChatSidebar
        editor={mockEditor}
        open={false}
        onOpenChange={vi.fn()}
      />
    )

    const aside = screen.getByLabelText("AI Document Assistant")
    expect(aside).toHaveAttribute("data-state", "closed")
    expect(aside).toHaveClass("w-0")
  })
})
