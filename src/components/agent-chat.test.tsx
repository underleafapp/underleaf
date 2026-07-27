import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { id: "user1", name: "Test", plan: "free" }, isLoading: false, userPlan: "free", hasOpenAiKey: true, hasGeminiKey: true, effectiveUserId: "user1" }),
  AuthProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

vi.mock("@/lib/api-key-storage", () => ({
  useApiKeys: () => ({ openAiKey: null, geminiKey: null, setOpenAiKey: vi.fn(), setGeminiKey: vi.fn() }),
}))

vi.mock("@/components/ui/sheet", () => ({
  Sheet: ({ children }: any) => <div data-testid="sheet">{children}</div>,
  SheetTrigger: ({ children }: any) => <div data-testid="sheet-trigger">{children}</div>,
  SheetContent: ({ children }: any) => <div data-testid="sheet-content">{children}</div>,
  SheetTitle: ({ children }: any) => <div data-testid="sheet-title">{children}</div>,
}))

vi.mock("@/components/ui/sonner", () => ({
  Toaster: () => null,
}))
vi.mock("sonner", () => ({
  toast: { error: vi.fn() },
}))

vi.mock("@/lib/analytics", () => ({
  Analytics: { agentToolUsed: vi.fn(), agentMessageSent: vi.fn(), chatMessageSent: vi.fn() },
}))

vi.mock("@/lib/client-logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

vi.mock("@/components/ui/message-scroller", () => ({
  MessageScrollerProvider: ({ children }: any) => <>{children}</>,
  MessageScroller: ({ children }: any) => <>{children}</>,
  MessageScrollerViewport: ({ children }: any) => <div>{children}</div>,
  MessageScrollerContent: ({ children }: any) => <div>{children}</div>,
  MessageScrollerItem: ({ children }: any) => <div>{children}</div>,
  MessageScrollerButton: () => null,
}))

vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: any) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: any) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onClick }: any) => <button type="button" onClick={onClick}>{children}</button>,
  DropdownMenuTrigger: ({ children }: any) => <div>{children}</div>,
  DropdownMenuRadioGroup: ({ children }: any) => <div>{children}</div>,
  DropdownMenuRadioItem: ({ children }: any) => <div>{children}</div>,
  DropdownMenuSub: ({ children }: any) => <div>{children}</div>,
  DropdownMenuSubContent: ({ children }: any) => <div>{children}</div>,
}))

vi.mock("@/components/ui/marker", () => ({
  Marker: ({ children }: any) => <div>{children}</div>,
  MarkerContent: ({ children }: any) => <div>{children}</div>,
  MarkerIcon: ({ children }: any) => <div>{children}</div>,
}))

vi.mock("@/components/change-review", () => ({
  ChangeReview: () => null,
}))

vi.mock("@/components/text-flip", () => ({
  TextFlip: ({ children }: any) => <>{children}</>,
}))

vi.mock("@/components/kibo-ui/marquee", () => ({
  Marquee: ({ children }: any) => <div>{children}</div>,
  MarqueeContent: ({ children }: any) => <div>{children}</div>,
  MarqueeFade: ({ children }: any) => <div>{children}</div>,
  MarqueeItem: ({ children }: any) => <div>{children}</div>,
}))

vi.mock("@/components/chat-input", () => ({
  ChatInput: ({ onSend }: any) => (
    <div data-testid="chat-input">
      <button type="button" onClick={() => onSend("test message")} data-testid="mock-send">Send</button>
    </div>
  ),
}))

vi.mock("@/components/chat-message", () => ({
  ChatMessage: ({ content, role }: any) => <div data-testid="chat-message" data-role={role}>{content}</div>,
}))

vi.mock("@/components/ui/skeleton", () => ({
  Skeleton: () => <div data-testid="skeleton" />,
}))

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: any) => <div>{children}</div>,
  DialogContent: ({ children }: any) => <div>{children}</div>,
  DialogHeader: ({ children }: any) => <div>{children}</div>,
  DialogTitle: ({ children }: any) => <div>{children}</div>,
  DialogDescription: ({ children }: any) => <div>{children}</div>,
}))

vi.mock("@/components/api-key-settings", () => ({
  ApiKeySettings: () => null,
}))

vi.mock("@/components/waitlist-dialog", () => ({
  WaitlistDialog: () => null,
}))

vi.mock("@/components/rate-limit-dialog", () => ({
  RateLimitDialog: () => null,
}))

vi.mock("@phosphor-icons/react", () => ({
  SpinnerGapIcon: () => <svg data-testid="spinner" />,
  SpinnerIcon: () => <svg data-testid="spinner" />,
  CursorIcon: () => <svg data-testid="cursor" />,
  PlusIcon: () => <svg />,
  CheckSquareIcon: () => <svg />,
  NotePencilIcon: () => <svg />,
  TrashIcon: () => <svg />,
  ArrowsDownUpIcon: () => <svg />,
  FileTextIcon: () => <svg />,
  SlidersHorizontalIcon: () => <svg />,
  LayoutIcon: () => <svg />,
  CaretDownIcon: () => <svg />,
  KeyIcon: () => <svg />,
  ArrowsInIcon: () => <svg />,
  PlayIcon: () => <svg />,
  ArrowCounterClockwiseIcon: () => <svg />,
  SigmaIcon: () => <svg />,
  WarningIcon: () => <svg />,
  ImageIcon: () => <svg />,
  ChartBarHorizontalIcon: () => <svg />,
  QuotesIcon: () => <svg />,
  BookOpenIcon: () => <svg />,
  ListChecksIcon: () => <svg />,
  ListIcon: () => <svg />,
  FolderOpenIcon: () => <svg />,
  XIcon: () => <svg />,
}))

vi.mock("@/components/ui/button", () => ({
  Button: ({ children, ...props }: any) => <button type="button" {...props}>{children}</button>,
}))

import { AgentChat } from "./agent-chat"
import type { Block } from "@/types/block"
import { defaultPdfOptions } from "@/lib/api"

beforeEach(() => {
  globalThis.fetch = vi.fn()
})

const defaultBlocks: Block[] = []
const defaultProps = {
  blocks: defaultBlocks,
  title: "Test",
  pdfOptions: defaultPdfOptions,
  onBlocksChange: vi.fn(),
  onTitleChange: vi.fn(),
  onPdfOptionsChange: vi.fn(),
}

describe("AgentChat", () => {
  it("renders trigger button by default", () => {
    render(<AgentChat {...defaultProps} />)
    expect(screen.getByTitle("AI Document Assistant")).toBeInTheDocument()
  })

  it("hides trigger when hideTrigger is true", () => {
    render(<AgentChat {...defaultProps} hideTrigger />)
    expect(screen.queryByTitle("AI Document Assistant")).not.toBeInTheDocument()
  })

  it("renders embedded mode without sheet wrapper", () => {
    render(<AgentChat {...defaultProps} embedded />)
    expect(screen.queryByTestId("sheet")).not.toBeInTheDocument()
  })

  it("shows welcome message when no messages", () => {
    render(<AgentChat {...defaultProps} embedded />)
    expect(screen.getByText(/what can i help you with/i)).toBeInTheDocument()
  })

  it("sends message and displays SSE response", async () => {
    const user = userEvent.setup()
    let readCallCount = 0
    const mockSseBody = {
      getReader: () => ({
        read: () => {
          readCallCount++
          if (readCallCount > 1) return Promise.resolve({ done: true, value: undefined })
          const data = JSON.stringify({ type: "text", content: "Hello from agent", sessionId: "s1" })
          return Promise.resolve({ done: false, value: new TextEncoder().encode("data: " + data + "\n\n") })
        },
        cancel: vi.fn(),
        releaseLock: vi.fn(),
      }),
    }
    const mockResponse = {
      ok: true,
      body: mockSseBody,
      headers: new Headers(),
      json: vi.fn().mockRejectedValue(new Error("no json")),
      text: vi.fn().mockRejectedValue(new Error("no text")),
    }
    globalThis.fetch = vi.fn().mockResolvedValue(mockResponse)

    render(<AgentChat {...defaultProps} embedded />)
    await user.click(screen.getByRole("button", { name: /send/i }))
    await waitFor(() => expect(screen.getByText("Hello from agent")).toBeInTheDocument())
  })

  it("displays tool call markers from SSE events", async () => {
    const user = userEvent.setup()
    let readCallCount = 0
    const mockSseBody = {
      getReader: () => ({
        read: () => {
          readCallCount++
          if (readCallCount > 2) return Promise.resolve({ done: true, value: undefined })
          const data = JSON.stringify({ type: "tool_call", name: "addBlock", label: "Added block", args: { type: "section" }, sessionId: "s1" })
          return Promise.resolve({ done: false, value: new TextEncoder().encode("data: " + data + "\n\n") })
        },
        cancel: vi.fn(),
        releaseLock: vi.fn(),
      }),
    }
    const mockResponse = {
      ok: true,
      body: mockSseBody,
      headers: new Headers(),
      json: vi.fn().mockRejectedValue(new Error("no json")),
      text: vi.fn().mockRejectedValue(new Error("no text")),
    }
    globalThis.fetch = vi.fn().mockResolvedValue(mockResponse)

    render(<AgentChat {...defaultProps} embedded />)
    await user.click(screen.getByRole("button", { name: /send/i }))
    await waitFor(() => {
      const labels = screen.getAllByText(/Added block/i)
      expect(labels.length).toBeGreaterThanOrEqual(1)
    })
  })

  it("handles question event", async () => {
    const user = userEvent.setup()
    let readCallCount = 0
    const mockSseBody = {
      getReader: () => ({
        read: () => {
          readCallCount++
          if (readCallCount > 1) return Promise.resolve({ done: true, value: undefined })
          const data = JSON.stringify({ type: "question", question: "What heading?", sessionId: "s1" })
          return Promise.resolve({ done: false, value: new TextEncoder().encode("data: " + data + "\n\n") })
        },
        cancel: vi.fn(),
        releaseLock: vi.fn(),
      }),
    }
    const mockResponse = {
      ok: true,
      body: mockSseBody,
      headers: new Headers(),
      json: vi.fn().mockRejectedValue(new Error("no json")),
      text: vi.fn().mockRejectedValue(new Error("no text")),
    }
    globalThis.fetch = vi.fn().mockResolvedValue(mockResponse)

    const onStatusChange = vi.fn()
    render(<AgentChat {...defaultProps} embedded onStatusChange={onStatusChange} />)
    await user.click(screen.getByRole("button", { name: /send/i }))
    await waitFor(() => expect(screen.getByText(/what heading/i)).toBeInTheDocument())
  })

  it("handles fetch error without crashing", async () => {
    const user = userEvent.setup()
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("Network error"))
    render(<AgentChat {...defaultProps} embedded />)
    // Should still have the chat input after fetch error
    await user.click(screen.getByRole("button", { name: /send/i }))
    await waitFor(() => expect(screen.getByTestId("chat-input")).toBeInTheDocument())
  })
})
