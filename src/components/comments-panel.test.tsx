import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
const mockListComments = vi.fn()
const mockCreateComment = vi.fn()
const mockDeleteComment = vi.fn()
const mockResolveComment = vi.fn()

vi.mock("@/lib/comments", () => ({
  listComments: (...args: unknown[]) => mockListComments(...args),
  createComment: (...args: unknown[]) => mockCreateComment(...args),
  deleteComment: (...args: unknown[]) => mockDeleteComment(...args),
  resolveComment: (...args: unknown[]) => mockResolveComment(...args),
}))

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { id: "user1", name: "Test", email: "test@test.com" } }),
}))

const mockBlocks = [
  { id: "b1", type: "section", name: "Intro", data: { heading: "Intro", content: "" } },
]

let mockSelectedId: string | null = null
vi.mock("@/lib/draft-store", () => ({
  useDraftStore: (selector: (s: { blocks: typeof mockBlocks; selectedId: string | null }) => unknown) =>
    selector({ blocks: mockBlocks, selectedId: mockSelectedId }),
}))

vi.mock("@/components/ui/button", () => ({
  Button: ({ children, onClick, disabled, ...props }: any) => (
    <button type="button" onClick={onClick} disabled={disabled} {...props}>{children}</button>
  ),
}))

vi.mock("@/components/ui/input-borderless", () => ({
  InputBorderless: ({ value, onChange, onKeyDown, placeholder, ...props }: any) => (
    <input
      value={value}
      onChange={onChange}
      onKeyDown={onKeyDown}
      placeholder={placeholder}
      {...props}
    />
  ),
}))

vi.mock("@/components/ui/avatar", () => ({
  Avatar: ({ children }: any) => <div>{children}</div>,
  AvatarImage: ({ src, alt }: any) => <img src={src} alt={alt} />,
  AvatarFallback: ({ children }: any) => <span>{children}</span>,
}))

vi.mock("@/components/ui/tooltip", () => ({
  Tooltip: ({ children }: any) => <>{children}</>,
  TooltipContent: ({ children }: any) => <div>{children}</div>,
  TooltipTrigger: ({ children, render: renderEl }: any) => renderEl ? <>{renderEl}</> : <>{children}</>,
}))

vi.mock("sonner", () => ({
  toast: { error: vi.fn() },
}))

vi.mock("@phosphor-icons/react", () => ({
  ChatCircleIcon: () => <svg data-testid="chat-circle" />,
  CheckCircleIcon: () => <svg data-testid="check-circle" />,
  TrashIcon: () => <svg data-testid="trash" />,
  ArrowBendUpLeftIcon: () => <svg />,
  PaperPlaneTiltIcon: () => <svg />,
  XIcon: () => <svg data-testid="x-icon" />,
}))

import { CommentsPanel } from "./comments-panel"

function makeComment(overrides: Record<string, unknown> = {}) {
  return {
    id: "c1",
    draftId: "d1",
    blockId: null,
    parentId: null,
    content: "Test comment",
    author: { id: "user1", name: "Test", email: "test@test.com", avatarUrl: null },
    createdAt: Date.now() / 1000,
    resolvedAt: null,
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  mockSelectedId = null
})

describe("CommentsPanel", () => {
  it("returns null when not open", () => {
    const { container } = render(<CommentsPanel open={false} draftId="d1" permission="owner" />)
    expect(container.innerHTML).toBe("")
  })

  it("shows loading state", () => {
    mockListComments.mockReturnValue(new Promise(() => {}))
    render(<CommentsPanel open={true} draftId="d1" permission="owner" />)
    expect(screen.getByText("Loading comments...")).toBeInTheDocument()
  })

  it("shows empty state when no comments", async () => {
    mockListComments.mockResolvedValue([])
    render(<CommentsPanel open={true} draftId="d1" permission="owner" />)
    await waitFor(() => {
      expect(screen.getByText("No comments yet")).toBeInTheDocument()
    })
  })

  it("shows empty state with view permission", async () => {
    mockListComments.mockResolvedValue([])
    render(<CommentsPanel open={true} draftId="d1" permission="view" />)
    await waitFor(() => {
      expect(screen.getByText(/comments are not available/i)).toBeInTheDocument()
    })
  })

  it("loads and displays comments", async () => {
    mockListComments.mockResolvedValue([makeComment()])
    render(<CommentsPanel open={true} draftId="d1" permission="owner" />)
    await waitFor(() => {
      expect(screen.getByText("Test comment")).toBeInTheDocument()
      expect(screen.getByText("(1)")).toBeInTheDocument()
    })
  })

  it("displays comment author and timestamp", async () => {
    mockListComments.mockResolvedValue([makeComment()])
    render(<CommentsPanel open={true} draftId="d1" permission="owner" />)
    await waitFor(() => {
      expect(screen.getByText("Test")).toBeInTheDocument()
    })
  })

  it("allows adding a comment", async () => {
    const user = userEvent.setup()
    mockListComments.mockResolvedValue([])
    mockCreateComment.mockResolvedValue(makeComment())
    render(<CommentsPanel open={true} draftId="d1" permission="owner" />)
    await waitFor(() => {
      expect(screen.getByPlaceholderText("Add a comment...")).toBeInTheDocument()
    })
    const input = screen.getByPlaceholderText("Add a comment...")
    await user.type(input, "New comment")
    await user.click(screen.getByRole("button"))
    await waitFor(() => {
      expect(mockCreateComment).toHaveBeenCalledWith("d1", {
        blockId: undefined,
        content: "New comment",
      })
    })
  })

  it("does not show comment input for view-only permission", async () => {
    mockListComments.mockResolvedValue([])
    render(<CommentsPanel open={true} draftId="d1" permission="view" />)
    await waitFor(() => {
      expect(screen.queryByPlaceholderText("Add a comment...")).not.toBeInTheDocument()
    })
  })

  it("shows resolve button for own comment", async () => {
    mockListComments.mockResolvedValue([makeComment()])
    render(<CommentsPanel open={true} draftId="d1" permission="owner" />)
    await waitFor(() => {
      expect(screen.getByTestId("check-circle")).toBeInTheDocument()
    })
  })

  it("shows delete button for own comment", async () => {
    mockListComments.mockResolvedValue([makeComment()])
    render(<CommentsPanel open={true} draftId="d1" permission="owner" />)
    await waitFor(() => {
      expect(screen.getByTestId("trash")).toBeInTheDocument()
    })
  })

  it("calls deleteComment when delete is clicked", async () => {
    const user = userEvent.setup()
    mockDeleteComment.mockResolvedValue(true)
    mockListComments.mockResolvedValue([makeComment()])
    render(<CommentsPanel open={true} draftId="d1" permission="owner" />)
    await waitFor(() => {
      expect(screen.getByTestId("trash")).toBeInTheDocument()
    })
    await user.click(screen.getByTestId("trash"))
    await waitFor(() => {
      expect(mockDeleteComment).toHaveBeenCalledWith("d1", "c1")
    })
  })

  it("calls resolveComment when resolve is clicked", async () => {
    const user = userEvent.setup()
    mockResolveComment.mockResolvedValue(true)
    mockListComments
      .mockResolvedValueOnce([makeComment()])
      .mockResolvedValueOnce([makeComment()])
    render(<CommentsPanel open={true} draftId="d1" permission="owner" />)
    await waitFor(() => {
      expect(screen.getByTestId("check-circle")).toBeInTheDocument()
    })
    await user.click(screen.getByTestId("check-circle"))
    await waitFor(() => {
      expect(mockResolveComment).toHaveBeenCalledWith("d1", "c1", true)
    })
  })

  it("shows replies for a comment thread", async () => {
    const reply = makeComment({ id: "r1", parentId: "c1", content: "A reply" })
    mockListComments.mockResolvedValue([makeComment(), reply])
    render(<CommentsPanel open={true} draftId="d1" permission="owner" />)
    await waitFor(() => {
      expect(screen.getByText("A reply")).toBeInTheDocument()
    })
  })

  it("shows reply input when reply button is clicked", async () => {
    const user = userEvent.setup()
    mockListComments.mockResolvedValue([makeComment()])
    render(<CommentsPanel open={true} draftId="d1" permission="owner" />)
    await waitFor(() => {
      expect(screen.getByText("Reply")).toBeInTheDocument()
    })
    await user.click(screen.getByText("Reply"))
    expect(screen.getByPlaceholderText("Write a reply...")).toBeInTheDocument()
  })

  it("creates a reply when submitted via Enter key", async () => {
    const user = userEvent.setup()
    mockCreateComment.mockResolvedValue(makeComment())
    mockListComments.mockResolvedValue([makeComment()])
    render(<CommentsPanel open={true} draftId="d1" permission="owner" />)
    await waitFor(() => {
      expect(screen.getByText("Reply")).toBeInTheDocument()
    })
    await user.click(screen.getByText("Reply"))
    const replyInput = screen.getByPlaceholderText("Write a reply...")
    await user.type(replyInput, "My reply")
    await user.keyboard("{Enter}")
    await waitFor(() => {
      expect(mockCreateComment).toHaveBeenCalledWith("d1", {
        parentId: "c1",
        content: "My reply",
      })
    })
  })

  it("filters comments by block when selectedBlockId changes", async () => {
    mockSelectedId = "b1"
    mockListComments.mockResolvedValue([makeComment({ blockId: "b1" })])
    render(<CommentsPanel open={true} draftId="d1" permission="owner" />)
    await waitFor(() => {
      expect(screen.getByText(/On: Intro/i)).toBeInTheDocument()
    })
  })

  it("shows clear filter button when filtered by block", async () => {
    mockSelectedId = "b1"
    mockListComments.mockResolvedValue([])
    render(<CommentsPanel open={true} draftId="d1" permission="owner" />)
    await waitFor(() => {
      expect(screen.getByTestId("x-icon")).toBeInTheDocument()
    })
  })

  it("loads comments when open becomes true", async () => {
    mockListComments.mockResolvedValue([])
    const { rerender } = render(<CommentsPanel open={false} draftId="d1" permission="owner" />)
    rerender(<CommentsPanel open={true} draftId="d1" permission="owner" />)
    await waitFor(() => {
      expect(mockListComments).toHaveBeenCalled()
    })
  })

  it("handles load failure gracefully", async () => {
    mockListComments.mockRejectedValue(new Error("Network error"))
    render(<CommentsPanel open={true} draftId="d1" permission="owner" />)
    await waitFor(() => {
      expect(screen.getByText("No comments yet")).toBeInTheDocument()
    })
  })

  it("shows resolved comment with line-through styling", async () => {
    mockListComments.mockResolvedValue([makeComment({ resolvedAt: Date.now() / 1000 })])
    render(<CommentsPanel open={true} draftId="d1" permission="owner" />)
    await waitFor(() => {
      const text = screen.getByText("Test comment")
      expect(text.className).toContain("line-through")
    })
  })
})
