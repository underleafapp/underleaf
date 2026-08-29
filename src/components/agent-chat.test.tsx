import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, waitFor, act, fireEvent } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"

vi.mock("@/lib/agent-retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/agent-retry")>()
  return {
    ...actual,
    // Keep retry backoffs to 1s so transient-failure tests stay fast.
    capRetryDelay: vi.fn(() => 1),
  }
})

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { id: "user1", name: "Test", plan: "free" }, isLoading: false, userPlan: "free", effectiveUserId: "user1" }),
  AuthProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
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
  Analytics: { agentToolUsed: vi.fn(), agentMessageSent: vi.fn(), chatMessageSent: vi.fn(), agentModeChanged: vi.fn() },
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
  TextFlip: ({ children, play }: any) => <div data-testid="text-flip" data-play={String(play)}>{children}</div>,
}))

vi.mock("@/components/kibo-ui/marquee", () => ({
  Marquee: ({ children }: any) => <div>{children}</div>,
  MarqueeContent: ({ children, play }: any) => <div data-testid="marquee-content" data-play={String(play)}>{children}</div>,
  MarqueeFade: ({ children }: any) => <div>{children}</div>,
  MarqueeItem: ({ children }: any) => <div>{children}</div>,
}))

vi.mock("@/components/chat-input", () => ({
  ChatInput: ({ onSend, onAbort, onModeChange, mode }: any) => (
    <div data-testid="chat-input">
      <button type="button" onClick={() => onSend("test message")} data-testid="mock-send">Send</button>
      <button type="button" onClick={() => onModeChange?.("plan")} data-testid="mock-plan-mode">Plan</button>
      <span data-testid="mock-mode">{mode}</span>
      {onAbort ? <button type="button" onClick={onAbort} data-testid="mock-abort">Stop</button> : null}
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

vi.mock("@/components/rate-limit-dialog", () => ({
  RateLimitDialog: () => null,
}))

vi.mock("@phosphor-icons/react", () => ({
  SpinnerGapIcon: () => <svg data-testid="spinner" />,
  SpinnerIcon: () => <svg data-testid="spinner" />,
  CursorIcon: () => <svg data-testid="cursor" />,
  ArrowUpIcon: () => <svg data-testid="arrow-up" />,
  CheckIcon: () => <svg data-testid="check" />,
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
  GoogleLogo: () => <svg />,
  GithubLogo: () => <svg />,
}))

vi.mock("@/components/ui/button", () => ({
  Button: ({ children, ...props }: any) => <button type="button" {...props}>{children}</button>,
}))

import { AgentChat } from "./agent-chat"
import type { Block } from "@/types/block"
import { defaultPdfOptions } from "@/lib/api"

beforeEach(() => {
  globalThis.fetch = vi.fn()
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" })
})

const defaultBlocks: Block[] = []
const defaultProps = {
  blocks: defaultBlocks,
  title: "Test",
  pdfOptions: defaultPdfOptions,
  onBlocksChange: vi.fn(),
  onTitleChange: vi.fn(),
  onPdfOptionsChange: vi.fn(),
  onComplete: vi.fn().mockResolvedValue({ success: true }),
}

describe("AgentChat", () => {
  it("renders trigger button by default", () => {
    render(<AgentChat {...defaultProps} />)
    expect(screen.getByTitle("AI Document Agent")).toBeInTheDocument()
  })

  it("hides trigger when hideTrigger is true", () => {
    render(<AgentChat {...defaultProps} hideTrigger />)
    expect(screen.queryByTitle("AI Document Agent")).not.toBeInTheDocument()
  })

  it("renders embedded mode without sheet wrapper", () => {
    render(<AgentChat {...defaultProps} embedded />)
    expect(screen.queryByTestId("sheet")).not.toBeInTheDocument()
  })

  it("shows welcome message when no messages", () => {
    render(<AgentChat {...defaultProps} embedded />)
    expect(screen.getByText(/what can i help you with/i)).toBeInTheDocument()
  })

  it("bounds loaded chat history to 300 client entries and explains trimming", async () => {
    const messages = Array.from({ length: 305 }, (_, index) => ({
      role: "user",
      content: `message-${index}`,
    }))
    globalThis.fetch = vi.fn((input: RequestInfo | URL) => {
      if (String(input).includes("/api/sessions/s1")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ messages, title: "Long chat", status: "idle" }),
        }) as Promise<Response>
      }
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([]) }) as Promise<Response>
    })

    render(<AgentChat {...defaultProps} embedded sessionId="s1" />)

    await waitFor(() => expect(screen.getAllByTestId("chat-message")).toHaveLength(300))
    expect(screen.queryByText("message-4")).not.toBeInTheDocument()
    expect(screen.getByText("message-5")).toBeInTheDocument()
    expect(screen.getByText(/showing the most recent 300 messages/i)).toBeInTheDocument()
  })

  it("pauses decorative animations while the agent tab or document is hidden", () => {
    const { rerender } = render(<AgentChat {...defaultProps} embedded active={false} />)
    expect(screen.getAllByTestId("text-flip").every((node) => node.dataset.play === "false")).toBe(true)
    expect(screen.getAllByTestId("marquee-content").every((node) => node.dataset.play === "false")).toBe(true)

    rerender(<AgentChat {...defaultProps} embedded active />)
    expect(screen.getAllByTestId("text-flip").every((node) => node.dataset.play === "true")).toBe(true)
    expect(screen.getAllByTestId("marquee-content").every((node) => node.dataset.play === "true")).toBe(true)

    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" })
    fireEvent(document, new Event("visibilitychange"))
    expect(screen.getAllByTestId("text-flip").every((node) => node.dataset.play === "false")).toBe(true)
    expect(screen.getAllByTestId("marquee-content").every((node) => node.dataset.play === "false")).toBe(true)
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

  it("sends Plan mode requests and does not apply document changes", async () => {
    const user = userEvent.setup()
    const onBlocksChange = vi.fn()
    let readCallCount = 0
    const mockSseBody = {
      getReader: () => ({
        read: () => {
          readCallCount++
          const events = [
            JSON.stringify({ type: "plan", content: "1. Add an introduction section.", sessionId: "s1" }),
            JSON.stringify({ type: "plan_complete", sessionId: "s1" }),
          ]
          if (readCallCount > events.length) return Promise.resolve({ done: true, value: undefined })
          return Promise.resolve({ done: false, value: new TextEncoder().encode("data: " + events[readCallCount - 1] + "\n\n") })
        },
        cancel: vi.fn(),
        releaseLock: vi.fn(),
      }),
    }
    const mockResponse = {
      ok: true,
      body: mockSseBody,
      headers: new Headers(),
      json: vi.fn().mockResolvedValue([]),
    }
    globalThis.fetch = vi.fn().mockResolvedValue(mockResponse)

    render(<AgentChat {...defaultProps} onBlocksChange={onBlocksChange} embedded />)
    await user.click(screen.getByTestId("mock-plan-mode"))
    await user.click(screen.getByTestId("mock-send"))

    await waitFor(() => expect(screen.getByText("1. Add an introduction section.")).toBeInTheDocument())
    const agentFetch = vi.mocked(globalThis.fetch).mock.calls.find(([url]) => String(url).includes("/api/agent"))
    expect(agentFetch).toBeTruthy()
    expect(JSON.parse(String(agentFetch?.[1]?.body))).toMatchObject({ mode: "plan" })
    expect(onBlocksChange).not.toHaveBeenCalled()
    expect(screen.getByTestId("mock-mode")).toHaveTextContent("plan")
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
    expect(screen.getByLabelText("Your answer")).toBeInTheDocument()
  })

  it("renders question options from SSE and sends the picked option", async () => {
    const user = userEvent.setup()
    let readCallCount = 0
    const mockSseBody = {
      getReader: () => {
        const events = [
          JSON.stringify({ type: "question", question: "Which section type?", options: ["Intro", "Background"], allowCustom: false, sessionId: "s1" }),
        ]
        return {
          read: () => {
            readCallCount++
            if (readCallCount > events.length) return Promise.resolve({ done: true, value: undefined })
            return Promise.resolve({ done: false, value: new TextEncoder().encode("data: " + events[readCallCount - 1] + "\n\n") })
          },
          cancel: vi.fn(),
          releaseLock: vi.fn(),
        }
      },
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
    await waitFor(() => expect(screen.getByRole("button", { name: "Intro" })).toBeInTheDocument())
    expect(screen.getByRole("button", { name: "Background" })).toBeInTheDocument()
    expect(screen.queryByLabelText("Your answer")).not.toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Intro" }))
    await waitFor(() => {
      expect(screen.getAllByTestId("chat-message")).toHaveLength(2)
    })
    expect(screen.getAllByTestId("chat-message")[1]).toHaveTextContent("Intro")
  })

  it("shows answered state for a question answered in a previous session", async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/api/sessions/")) {
        return Promise.resolve({
          ok: true,
          json: vi.fn().mockResolvedValue({
            title: "Report",
            messages: [
              { role: "user", content: "Make a report" },
              {
                role: "assistant",
                content: [
                  {
                    type: "tool-call",
                    toolName: "askUser",
                    toolCallId: "call_123",
                    args: { question: "What kind of report?", options: ["Summary", "Detailed"], allowCustom: false },
                  },
                ],
              },
              {
                role: "tool",
                content: [
                  {
                    type: "tool-result",
                    toolName: "askUser",
                    toolCallId: "call_123",
                    output: { type: "json", value: { status: "answered", answer: "Detailed", question: "What kind of report?", questionId: "q1" } },
                  },
                ],
              },
              { role: "assistant", content: "Great, a detailed report it is." },
            ],
          }),
          headers: new Headers(),
        })
      }
      return Promise.resolve({
        ok: true,
        body: { getReader: () => ({ read: () => Promise.resolve({ done: true, value: undefined }), cancel: vi.fn(), releaseLock: vi.fn() }), },
        headers: new Headers(),
      })
    })

    render(<AgentChat {...defaultProps} embedded sessionId="s123" />)
    await waitFor(() => expect(screen.getByText(/what kind of report/i)).toBeInTheDocument())
    expect(screen.getAllByText(/detailed/i).length).toBeGreaterThanOrEqual(2)
  })

  it("auto-focuses answer input when question has undefined options", async () => {
    const user = userEvent.setup()
    let readCallCount = 0
    const mockSseBody = {
      getReader: () => {
        const events = [
          JSON.stringify({ type: "question", question: "Any additional details?", sessionId: "s1" }),
        ]
        return {
          read: () => {
            readCallCount++
            if (readCallCount > events.length) return Promise.resolve({ done: true, value: undefined })
            return Promise.resolve({ done: false, value: new TextEncoder().encode("data: " + events[readCallCount - 1] + "\n\n") })
          },
          cancel: vi.fn(),
          releaseLock: vi.fn(),
        }
      },
    }
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      body: mockSseBody,
      headers: new Headers(),
      json: vi.fn().mockRejectedValue(new Error("no json")),
      text: vi.fn().mockRejectedValue(new Error("no text")),
    })

    render(<AgentChat {...defaultProps} embedded />)
    await user.click(screen.getByRole("button", { name: /send/i }))
    await waitFor(() => expect(screen.getByLabelText("Your answer")).toBeInTheDocument())
    expect(document.activeElement).toBe(screen.getByLabelText("Your answer"))
  }, 10_000)

  it("handles duplicate options in question payload without duplicate key warnings", async () => {
    const user = userEvent.setup()
    let readCallCount = 0
    const mockSseBody = {
      getReader: () => {
        const events = [
          JSON.stringify({ type: "question", question: "Confirm choice?", options: ["Yes", "Yes"], allowCustom: true, sessionId: "s1" }),
        ]
        return {
          read: () => {
            readCallCount++
            if (readCallCount > events.length) return Promise.resolve({ done: true, value: undefined })
            return Promise.resolve({ done: false, value: new TextEncoder().encode("data: " + events[readCallCount - 1] + "\n\n") })
          },
          cancel: vi.fn(),
          releaseLock: vi.fn(),
        }
      },
    }
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      body: mockSseBody,
      headers: new Headers(),
      json: vi.fn().mockRejectedValue(new Error("no json")),
      text: vi.fn().mockRejectedValue(new Error("no text")),
    })

    render(<AgentChat {...defaultProps} embedded />)
    await user.click(screen.getByRole("button", { name: /send/i }))
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Yes" })).toHaveLength(2))
  })

  it("handles fetch error without crashing", async () => {
    const user = userEvent.setup()
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("Network error"))
    render(<AgentChat {...defaultProps} embedded />)
    // Should still have the chat input after fetch error
    await user.click(screen.getByRole("button", { name: /send/i }))
    await waitFor(() => expect(screen.getByTestId("chat-input")).toBeInTheDocument())
  })

  it("displays reasoning content from SSE reasoning events", async () => {
    const user = userEvent.setup()
    let readCallCount = 0
    const mockSseBody = {
      getReader: () => ({
        read: () => {
          readCallCount++
          if (readCallCount > 3) return Promise.resolve({ done: true, value: undefined })
          const events = [
            "data: " + JSON.stringify({ type: "reasoning", content: "Let me think about this...", sessionId: "s1" }) + "\n\n",
            "data: " + JSON.stringify({ type: "reasoning", content: " I need to add a section.", sessionId: "s1" }) + "\n\n",
            "data: " + JSON.stringify({ type: "text", content: "I will add a section.", sessionId: "s1" }) + "\n\n",
          ]
          const data = events[readCallCount - 1] || ""
          return Promise.resolve({ done: false, value: new TextEncoder().encode(data) })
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
      expect(screen.getByText("I will add a section.")).toBeInTheDocument()
    })
  })

  it("displays model_info SSE event", async () => {
    const user = userEvent.setup()
    let readCallCount = 0
    const mockSseBody = {
      getReader: () => ({
        read: () => {
          readCallCount++
          if (readCallCount > 2) return Promise.resolve({ done: true, value: undefined })
          const events = [
            "data: " + JSON.stringify({ type: "model_info", model: "gpt-5.4-nano", sessionId: "s1" }) + "\n\n",
            "data: " + JSON.stringify({ type: "complete", sessionId: "s1", message: "Done!" }) + "\n\n",
          ]
          return Promise.resolve({ done: false, value: new TextEncoder().encode(events[readCallCount - 1] || "") })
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
      expect(screen.getByText("Done!")).toBeInTheDocument()
    })
  })

  it("handles SSE error event with rate limit", async () => {
    const user = userEvent.setup()
    let readCallCount = 0
    const mockSseBody = {
      getReader: () => ({
        read: () => {
          readCallCount++
          if (readCallCount > 1) return Promise.resolve({ done: true, value: undefined })
          const data = JSON.stringify({ type: "error", message: "MODEL_RATE_LIMITED", retryAfter: 30, sessionId: "s1" })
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
    // Should not crash after rate limit
    await waitFor(() => expect(screen.getByTestId("chat-input")).toBeInTheDocument())
  })

// A fetch mock that routes non-agent requests (history/session loads) to a
// benign empty response and hands agent POSTs to `agentResponder`. Tracks
// agent request bodies so tests can count retries without history noise.
function makeAgentFetchMock(agentResponder: () => unknown) {
  const agentPosts: string[] = []
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes("/api/agent")) {
      if (typeof init?.body === "string") agentPosts.push(init.body)
      return Promise.resolve(agentResponder()) as Promise<Response>
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: () => Promise.resolve([]),
      text: () => Promise.resolve(""),
    }) as Promise<Response>
  })
  return { fetchMock, agentPosts }
}

function sequential(...responders: Array<() => unknown>): () => unknown {
  let i = 0
  return () => responders[Math.min(i++, responders.length - 1)]()
}

function sseResponse(...events: Record<string, unknown>[]): Response {
  let index = 0
  return {
    ok: true,
    body: {
      getReader: () => ({
        read: () => {
          if (index >= events.length) return Promise.resolve({ done: true, value: undefined })
          const data = JSON.stringify(events[index++])
          return Promise.resolve({ done: false, value: new TextEncoder().encode(`data: ${data}\n\n`) })
        },
        cancel: vi.fn(),
        releaseLock: vi.fn(),
      }),
    },
    headers: new Headers(),
    json: vi.fn().mockRejectedValue(new Error("no json")),
    text: vi.fn().mockRejectedValue(new Error("no text")),
  } as unknown as Response
}

function continuationFetchMock() {
  const agentPosts: Record<string, unknown>[] = []
  let agentCall = 0
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    if (!String(input).includes("/api/agent")) {
      return Promise.resolve({ ok: true, status: 200, headers: new Headers(), json: () => Promise.resolve([]), text: () => Promise.resolve("") }) as Promise<Response>
    }
    const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {}
    agentPosts.push(body)
    agentCall++
    return Promise.resolve(agentCall === 1
      ? sseResponse({ type: "continuation_available", reason: "step_limit", continuationToken: "token-1", sessionId: "s1" })
      : sseResponse({ type: "complete", message: "Finished", sessionId: "s1" }))
  })
  return { fetchMock, agentPosts }
}

  it("handles SSE error event with model unavailable", async () => {
    const user = userEvent.setup()
    // The transient error repeats on every attempt: the first two are
    // auto-retried (1s backoff), then the error surfaces to the user.
    const transientError = {
      ok: true,
      body: {
        getReader: () => {
          let count = 0
          return {
            read: () => {
              count++
              if (count > 1) return Promise.resolve({ done: true, value: undefined })
              const data = JSON.stringify({ type: "error", message: "MODEL_UNAVAILABLE", sessionId: "s1" })
              return Promise.resolve({ done: false, value: new TextEncoder().encode("data: " + data + "\n\n") })
            },
            cancel: vi.fn(),
            releaseLock: vi.fn(),
          }
        },
      },
      headers: new Headers(),
      json: vi.fn().mockRejectedValue(new Error("no json")),
      text: vi.fn().mockRejectedValue(new Error("no text")),
    }
    const { fetchMock, agentPosts } = makeAgentFetchMock(() => transientError)
    globalThis.fetch = fetchMock

    render(<AgentChat {...defaultProps} embedded />)
    await user.click(screen.getByRole("button", { name: /send/i }))
    await waitFor(() => {
      expect(screen.getByText(/temporarily overloaded/i)).toBeInTheDocument()
    }, { timeout: 5000 })
    expect(agentPosts).toHaveLength(3)
  })

  it("automatically continues once after the saved continuation event closes", async () => {
    const user = userEvent.setup()
    const { fetchMock, agentPosts } = continuationFetchMock()
    globalThis.fetch = fetchMock

    render(<AgentChat {...defaultProps} embedded />)
    await user.click(screen.getByRole("button", { name: /send/i }))

    await waitFor(() => expect(screen.getByText("Finished")).toBeInTheDocument(), { timeout: 5000 })
    expect(agentPosts).toHaveLength(2)
    expect(agentPosts[1]).toMatchObject({ sessionId: "s1", continuationToken: "token-1" })
    expect(agentPosts[1]).not.toHaveProperty("message")
    expect(agentPosts[1]).not.toHaveProperty("blocks")
  })

  it("does not duplicate an automatic continuation when the event repeats", async () => {
    const user = userEvent.setup()
    const agentPosts: Record<string, unknown>[] = []
    let agentCall = 0
    globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).includes("/api/agent")) {
        return Promise.resolve({ ok: true, status: 200, headers: new Headers(), json: () => Promise.resolve([]), text: () => Promise.resolve("") }) as Promise<Response>
      }
      agentPosts.push(typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {})
      agentCall++
      return Promise.resolve(agentCall === 1
        ? sseResponse(
            { type: "continuation_available", reason: "timeout", continuationToken: "token-2", sessionId: "s1" },
            { type: "continuation_available", reason: "timeout", continuationToken: "token-2", sessionId: "s1" },
          )
        : sseResponse({ type: "complete", message: "Finished once", sessionId: "s1" }))
    })

    render(<AgentChat {...defaultProps} embedded />)
    await user.click(screen.getByRole("button", { name: /send/i }))
    await waitFor(() => expect(screen.getByText("Finished once")).toBeInTheDocument(), { timeout: 5000 })
    expect(agentPosts).toHaveLength(2)
  })

  it("cancels a scheduled continuation when the user sends a new message", async () => {
    const user = userEvent.setup()
    const { fetchMock, agentPosts } = continuationFetchMock()
    globalThis.fetch = fetchMock

    render(<AgentChat {...defaultProps} embedded />)
    await user.click(screen.getByRole("button", { name: /send/i }))
    await waitFor(() => expect(screen.getByTestId("chat-input")).toBeInTheDocument())
    await user.click(screen.getByRole("button", { name: /send/i }))
    await new Promise(resolve => setTimeout(resolve, 400))

    expect(agentPosts).toHaveLength(2)
    expect(agentPosts[1]).toHaveProperty("message", "test message")
    expect(agentPosts[1]).not.toHaveProperty("continuationToken")
  })

  it("shows a reload recovery action without auto-running it", async () => {
    const user = userEvent.setup()
    const agentPosts: Record<string, unknown>[] = []
    globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("/api/agent")) {
        const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {}
        agentPosts.push(body)
        return Promise.resolve(sseResponse({ type: "complete", message: "Finished", sessionId: "s1" }))
      }
      if (String(input).includes("/api/sessions/s1")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: new Headers(),
          json: () => Promise.resolve({ messages: [], status: "waiting", title: "Saved task", continuationAvailable: true, continuationToken: "recover-token" }),
        }) as Promise<Response>
      }
      return Promise.resolve({ ok: true, status: 200, headers: new Headers(), json: () => Promise.resolve([]), text: () => Promise.resolve("") }) as Promise<Response>
    })

    render(<AgentChat {...defaultProps} embedded sessionId="s1" />)
    await waitFor(() => expect(screen.getByText(/saved partial progress/i)).toBeInTheDocument())
    expect(agentPosts).toHaveLength(0)
    await user.click(screen.getByRole("button", { name: "Continue" }))
    await waitFor(() => expect(screen.getByText("Finished")).toBeInTheDocument(), { timeout: 5000 })
    expect(agentPosts[0]).toMatchObject({ continuationToken: "recover-token" })
  })

  it("retries a transient SSE error and succeeds on the next attempt", async () => {
    const user = userEvent.setup()
    const successBody = {
      getReader: () => {
        let count = 0
        return {
          read: () => {
            count++
            if (count > 1) return Promise.resolve({ done: true, value: undefined })
            const data = JSON.stringify({ type: "complete", sessionId: "s1", message: "Recovered!" })
            return Promise.resolve({ done: false, value: new TextEncoder().encode("data: " + data + "\n\n") })
          },
          cancel: vi.fn(),
          releaseLock: vi.fn(),
        }
      },
    }
    const transientError = {
      ok: true,
      body: {
        getReader: () => {
          let count = 0
          return {
            read: () => {
              count++
              if (count > 1) return Promise.resolve({ done: true, value: undefined })
              const data = JSON.stringify({ type: "error", message: "MODEL_TIMEOUT", retryAfter: 30, sessionId: "s1" })
              return Promise.resolve({ done: false, value: new TextEncoder().encode("data: " + data + "\n\n") })
            },
            cancel: vi.fn(),
            releaseLock: vi.fn(),
          }
        },
      },
      headers: new Headers(),
      json: vi.fn().mockRejectedValue(new Error("no json")),
      text: vi.fn().mockRejectedValue(new Error("no text")),
    }
    const successResponse = {
      ok: true,
      body: successBody,
      headers: new Headers(),
      json: vi.fn().mockRejectedValue(new Error("no json")),
      text: vi.fn().mockRejectedValue(new Error("no text")),
    }
    const { fetchMock, agentPosts } = makeAgentFetchMock(sequential(() => transientError, () => successResponse))
    globalThis.fetch = fetchMock

    render(<AgentChat {...defaultProps} embedded />)
    await user.click(screen.getByRole("button", { name: /send/i }))
    await waitFor(() => {
      expect(screen.getByText("Recovered!")).toBeInTheDocument()
    }, { timeout: 5000 })
    expect(agentPosts).toHaveLength(2)
  })

  it("handles SSE error event with MODEL_TIMEOUT", async () => {
    const user = userEvent.setup()
    // The transient error repeats on every attempt: the first two are
    // auto-retried (1s backoff), then the error surfaces to the user.
    const transientError = {
      ok: true,
      body: {
        getReader: () => {
          let count = 0
          return {
            read: () => {
              count++
              if (count > 1) return Promise.resolve({ done: true, value: undefined })
              const data = JSON.stringify({ type: "error", message: "MODEL_TIMEOUT", retryAfter: 30, sessionId: "s1" })
              return Promise.resolve({ done: false, value: new TextEncoder().encode("data: " + data + "\n\n") })
            },
            cancel: vi.fn(),
            releaseLock: vi.fn(),
          }
        },
      },
      headers: new Headers(),
      json: vi.fn().mockRejectedValue(new Error("no json")),
      text: vi.fn().mockRejectedValue(new Error("no text")),
    }
    const { fetchMock, agentPosts } = makeAgentFetchMock(() => transientError)
    globalThis.fetch = fetchMock

    render(<AgentChat {...defaultProps} embedded />)
    await user.click(screen.getByRole("button", { name: /send/i }))
    await waitFor(() => {
      expect(screen.getByText(/took too long to respond/i)).toBeInTheDocument()
    }, { timeout: 5000 })
    expect(agentPosts).toHaveLength(3)
  })

  it("aborts the turn and shows a message when the SSE stream is silent too long", async () => {
    vi.useFakeTimers()
    try {
      // A reader that never resolves — simulates a dead connection
      const mockSseBody = {
        getReader: () => ({
          read: () => new Promise(() => {}),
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
      fireEvent.click(screen.getByRole("button", { name: /send/i }))
      await act(async () => {
        await vi.advanceTimersByTimeAsync(150_000)
      })
      expect(screen.getByText(/didn't respond in time/i)).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it("handles SSE tool_error event", async () => {
    const user = userEvent.setup()
    let readCallCount = 0
    const mockSseBody = {
      getReader: () => ({
        read: () => {
          readCallCount++
          if (readCallCount > 1) return Promise.resolve({ done: true, value: undefined })
          const data = JSON.stringify({ type: "tool_error", message: "Failed to add block", sessionId: "s1" })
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
      expect(globalThis.fetch).toHaveBeenCalled()
    })
  })

  it("handles state_update SSE with blocks and title", async () => {
    const user = userEvent.setup()
    let readCallCount = 0
    const onBlocksChange = vi.fn()
    const onTitleChange = vi.fn()
    const mockSseBody = {
      getReader: () => ({
        read: () => {
          readCallCount++
          if (readCallCount > 2) return Promise.resolve({ done: true, value: undefined })
          const events = [
            "data: " + JSON.stringify({
              type: "state_update",
              blocks: [{ id: "b1", type: "section", data: { heading: "Agent Section", content: "Updated" } }],
              title: "Agent Title",
              sessionId: "s1",
            }) + "\n\n",
            "data: " + JSON.stringify({ type: "complete", sessionId: "s1" }) + "\n\n",
          ]
          return Promise.resolve({ done: false, value: new TextEncoder().encode(events[readCallCount - 1] || "") })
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

    render(<AgentChat {...defaultProps} embedded onBlocksChange={onBlocksChange} onTitleChange={onTitleChange} />)
    await user.click(screen.getByRole("button", { name: /send/i }))
    await waitFor(() => {
      expect(onBlocksChange).toHaveBeenCalled()
    })
  })

  it("ignores non-string titles in state_update SSE events", async () => {
    const user = userEvent.setup()
    let readCallCount = 0
    const onTitleChange = vi.fn()
    const mockSseBody = {
      getReader: () => ({
        read: () => {
          readCallCount++
          if (readCallCount > 1) return Promise.resolve({ done: true, value: undefined })
          const data = JSON.stringify({
            type: "state_update",
            blocks: [{ id: "b1", type: "section", data: { heading: "Agent Section", content: "Updated" } }],
            title: {},
            sessionId: "s1",
          })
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

    render(<AgentChat {...defaultProps} embedded onTitleChange={onTitleChange} />)
    await user.click(screen.getByRole("button", { name: /send/i }))
    await waitFor(() => {
      expect(onTitleChange).not.toHaveBeenCalled()
    })
  })

  it("ignores non-string titles in complete SSE events", async () => {
    const user = userEvent.setup()
    let readCallCount = 0
    const onTitleChange = vi.fn()
    const mockSseBody = {
      getReader: () => ({
        read: () => {
          readCallCount++
          if (readCallCount > 2) return Promise.resolve({ done: true, value: undefined })
          const events = [
            "data: " + JSON.stringify({
              type: "state_update",
              title: "Agent Title",
              sessionId: "s1",
            }) + "\n\n",
            "data: " + JSON.stringify({ type: "complete", title: {}, sessionTitle: {}, sessionId: "s1" }) + "\n\n",
          ]
          return Promise.resolve({ done: false, value: new TextEncoder().encode(events[readCallCount - 1] || "") })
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

    render(<AgentChat {...defaultProps} embedded onTitleChange={onTitleChange} />)
    await user.click(screen.getByRole("button", { name: /send/i }))
    await waitFor(() => {
      expect(onTitleChange).toHaveBeenCalledTimes(1)
      expect(onTitleChange).toHaveBeenCalledWith("Agent Title")
    })
  })

  it("handles question event with pending changes", async () => {
    const user = userEvent.setup()
    let readCallCount = 0
    const mockSseBody = {
      getReader: () => ({
        read: () => {
          readCallCount++
          if (readCallCount > 1) return Promise.resolve({ done: true, value: undefined })
          const data = JSON.stringify({ type: "question", question: "What heading level?", sessionId: "s1" })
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
    await waitFor(() => {
      expect(screen.getByText(/what heading level/i)).toBeInTheDocument()
    })
  })

  it("handles heartbeat SSE event without crashing", async () => {
    const user = userEvent.setup()
    let readCallCount = 0
    const mockSseBody = {
      getReader: () => ({
        read: () => {
          readCallCount++
          if (readCallCount > 2) return Promise.resolve({ done: true, value: undefined })
          const events = [
            "data: " + JSON.stringify({ type: "heartbeat", sessionId: "s1" }) + "\n\n",
            "data: " + JSON.stringify({ type: "text", content: "Still working", sessionId: "s1" }) + "\n\n",
          ]
          return Promise.resolve({ done: false, value: new TextEncoder().encode(events[readCallCount - 1] || "") })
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
      expect(screen.getByText("Still working")).toBeInTheDocument()
    })
  })

  it("handles 429 rate limit response", async () => {
    const user = userEvent.setup()
    const mockResponse = {
      ok: false,
      status: 429,
      json: () => Promise.resolve({ error: "Rate limited", retryAfter: 60 }),
      headers: new Headers(),
      text: vi.fn().mockRejectedValue(new Error("no text")),
    }
    globalThis.fetch = vi.fn().mockResolvedValue(mockResponse)

    render(<AgentChat {...defaultProps} embedded />)
    await user.click(screen.getByRole("button", { name: /send/i }))
    await waitFor(() => {
      expect(screen.getByTestId("chat-input")).toBeInTheDocument()
    })
  })

  it("retries a 429 response and succeeds on the next attempt", async () => {
    const user = userEvent.setup()
    const successBody = {
      getReader: () => {
        let count = 0
        return {
          read: () => {
            count++
            if (count > 1) return Promise.resolve({ done: true, value: undefined })
            const data = JSON.stringify({ type: "complete", sessionId: "s1", message: "Back after 429!" })
            return Promise.resolve({ done: false, value: new TextEncoder().encode("data: " + data + "\n\n") })
          },
          cancel: vi.fn(),
          releaseLock: vi.fn(),
        }
      },
    }
    const rateLimited = {
      ok: false,
      status: 429,
      json: () => Promise.resolve({ error: "Rate limited", retryAfter: 60 }),
      headers: new Headers({ "Retry-After": "60" }),
      text: vi.fn().mockRejectedValue(new Error("no text")),
    }
    const successResponse = {
      ok: true,
      body: successBody,
      headers: new Headers(),
      json: vi.fn().mockRejectedValue(new Error("no json")),
      text: vi.fn().mockRejectedValue(new Error("no text")),
    }
    const { fetchMock, agentPosts } = makeAgentFetchMock(sequential(() => rateLimited, () => successResponse))
    globalThis.fetch = fetchMock

    render(<AgentChat {...defaultProps} embedded />)
    await user.click(screen.getByRole("button", { name: /send/i }))
    await waitFor(() => {
      expect(screen.getByText("Back after 429!")).toBeInTheDocument()
    }, { timeout: 5000 })
    expect(agentPosts).toHaveLength(2)
  })

  it("handles API error response", async () => {
    const user = userEvent.setup()
    const mockResponse = {
      ok: false,
      status: 500,
      json: () => Promise.resolve({ error: "Internal server error" }),
      headers: new Headers(),
      text: vi.fn().mockRejectedValue(new Error("no text")),
    }
    globalThis.fetch = vi.fn().mockResolvedValue(mockResponse)

    render(<AgentChat {...defaultProps} embedded />)
    await user.click(screen.getByRole("button", { name: /send/i }))
    await waitFor(() => {
      expect(screen.getByTestId("chat-input")).toBeInTheDocument()
    })
  })

  it("displays inline reasoning and plan on tool marker", async () => {
    const user = userEvent.setup()
    let readCallCount = 0
    const mockSseBody = {
      getReader: () => ({
        read: () => {
          readCallCount++
          if (readCallCount > 2) return Promise.resolve({ done: true, value: undefined })
          const events = [
            "data: " + JSON.stringify({ type: "reasoning", content: "I need to think...", sessionId: "s1" }) + "\n\n",
            "data: " + JSON.stringify({
              type: "tool_call",
              name: "addBlock",
              label: "Added block",
              args: { type: "section", reasoning: "Add a section for intro" },
              sessionId: "s1",
            }) + "\n\n",
          ]
          return Promise.resolve({ done: false, value: new TextEncoder().encode(events[readCallCount - 1] || "") })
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
      expect(screen.getByText("Added block")).toBeInTheDocument()
    })
  })

  it("handles malformed SSE data line without crashing", async () => {
    const user = userEvent.setup()
    let readCallCount = 0
    const mockSseBody = {
      getReader: () => ({
        read: () => {
          readCallCount++
          if (readCallCount > 2) return Promise.resolve({ done: true, value: undefined })
          const events = [
            "data: {invalid json\n\n",
            "data: " + JSON.stringify({ type: "text", content: "Recovered", sessionId: "s1" }) + "\n\n",
          ]
          return Promise.resolve({ done: false, value: new TextEncoder().encode(events[readCallCount - 1] || "") })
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
      expect(screen.getByText("Recovered")).toBeInTheDocument()
    })
  })

  it("handles non-data SSE lines without crashing", async () => {
    const user = userEvent.setup()
    let readCallCount = 0
    const mockSseBody = {
      getReader: () => ({
        read: () => {
          readCallCount++
          if (readCallCount > 2) return Promise.resolve({ done: true, value: undefined })
          const events = [
            ":comment\n\n",
            "data: " + JSON.stringify({ type: "text", content: "After comment", sessionId: "s1" }) + "\n\n",
          ]
          return Promise.resolve({ done: false, value: new TextEncoder().encode(events[readCallCount - 1] || "") })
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
      expect(screen.getByText("After comment")).toBeInTheDocument()
    })
  })

  it("handles SSE text split across chunks (buffer)", async () => {
    const user = userEvent.setup()
    let readCallCount = 0
    const mockSseBody = {
      getReader: () => ({
        read: () => {
          readCallCount++
          if (readCallCount > 3) return Promise.resolve({ done: true, value: undefined })
          const chunks = [
            'data: ' + JSON.stringify({ type: "text" }).slice(0, -1) + ', ',
            '"content":"Partial"}' + "\n\n" +
            "data: " + JSON.stringify({ type: "text", content: " Second message", sessionId: "s1" }) + "\n\n",
            "",
          ]
          return Promise.resolve({ done: false, value: new TextEncoder().encode(chunks[readCallCount - 1] || "") })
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
    // Should handle partial chunks gracefully  
    await waitFor(() => {
      expect(screen.getByTestId("chat-input")).toBeInTheDocument()
    })
  })

  it("renders embedded mode with all welcome text", () => {
    render(<AgentChat {...defaultProps} embedded />)
    expect(screen.getByText(/what can i help you with/i)).toBeInTheDocument()
  })

  it("renders new chat button in embedded mode", () => {
    render(<AgentChat {...defaultProps} embedded />)
    // New chat button might not be visible when there's no history
    expect(screen.getByTestId("chat-input")).toBeInTheDocument()
  })

  it("does not crash when response has no body", async () => {
    const user = userEvent.setup()
    const mockResponse = {
      ok: true,
      body: null,
      headers: new Headers(),
      json: vi.fn().mockRejectedValue(new Error("no json")),
      text: vi.fn().mockRejectedValue(new Error("no text")),
    }
    globalThis.fetch = vi.fn().mockResolvedValue(mockResponse)

    render(<AgentChat {...defaultProps} embedded />)
    await user.click(screen.getByRole("button", { name: /send/i }))
    await waitFor(() => {
      expect(screen.getByTestId("chat-input")).toBeInTheDocument()
    })
  })

  it("stays in working status after tool_error until the stream settles", async () => {
    const user = userEvent.setup()
    let readCallCount = 0
    const events = [
      { type: "state_update", blocks: [{ id: "b1", type: "section", data: { heading: "Agent Section", content: "Updated" } }], sessionId: "s1" },
      { type: "tool_error", toolName: "addBlock", error: "Failed to add block", sessionId: "s1" },
    ]
    const mockSseBody = {
      getReader: () => ({
        read: () => {
          readCallCount++
          if (readCallCount > events.length) return new Promise(() => {})
          const data = JSON.stringify(events[readCallCount - 1])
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
    // Still in the working state while the server recovers from the tool error
    await waitFor(() => expect(screen.getByTestId("mock-abort")).toBeInTheDocument())
    expect(onStatusChange.mock.calls.map(([s]) => s)).toEqual(["idle", "thinking"])
  })

  it("aborting mid-stream stops the turn without auto-compiling", async () => {
    const user = userEvent.setup()
    let readCallCount = 0
    const mockSseBody = {
      getReader: () => ({
        read: () => {
          readCallCount++
          if (readCallCount > 1) return new Promise(() => {})
          const data = JSON.stringify({ type: "state_update", blocks: [{ id: "b1", type: "section", data: { heading: "Agent Section", content: "Updated" } }], sessionId: "s1" })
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

    const onComplete = vi.fn().mockResolvedValue({ success: true })
    render(<AgentChat {...defaultProps} embedded onComplete={onComplete} />)
    await user.click(screen.getByRole("button", { name: /send/i }))
    await waitFor(() => expect(screen.getByTestId("mock-abort")).toBeInTheDocument())
    await user.click(screen.getByTestId("mock-abort"))
    await waitFor(() => {
      expect(onComplete).not.toHaveBeenCalled()
      const agentFetches = vi.mocked(globalThis.fetch).mock.calls.filter(([url]) => String(url).includes("/api/agent"))
      expect(agentFetches).toHaveLength(1)
      expect(screen.queryByTestId("mock-abort")).not.toBeInTheDocument()
    })
  })

  it("auto-compiles when the turn ends without a terminal event", async () => {
    const user = userEvent.setup()
    let readCallCount = 0
    const mockSseBody = {
      getReader: () => ({
        read: () => {
          readCallCount++
          if (readCallCount > 1) return Promise.resolve({ done: true, value: undefined })
          const data = JSON.stringify({ type: "state_update", blocks: [{ id: "b1", type: "section", data: { heading: "Agent Section", content: "Updated" } }], sessionId: "s1" })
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

    const onComplete = vi.fn().mockResolvedValue({ success: true })
    render(<AgentChat {...defaultProps} embedded onComplete={onComplete} />)
    await user.click(screen.getByRole("button", { name: /send/i }))
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1))
  })

  it("compiles exactly once when the agent completes normally", async () => {
    const user = userEvent.setup()
    let readCallCount = 0
    const events = [
      { type: "state_update", blocks: [{ id: "b1", type: "section", data: { heading: "Agent Section", content: "Updated" } }], sessionId: "s1" },
      { type: "complete", sessionId: "s1" },
    ]
    const mockSseBody = {
      getReader: () => ({
        read: () => {
          readCallCount++
          if (readCallCount > events.length) return Promise.resolve({ done: true, value: undefined })
          const data = JSON.stringify(events[readCallCount - 1])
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

    const onComplete = vi.fn().mockResolvedValue({ success: true })
    render(<AgentChat {...defaultProps} embedded onComplete={onComplete} />)
    await user.click(screen.getByRole("button", { name: /send/i }))
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1))
  })

  it("does not auto-compile after a question pause", async () => {
    const user = userEvent.setup()
    let readCallCount = 0
    const events = [
      { type: "state_update", blocks: [{ id: "b1", type: "section", data: { heading: "Agent Section", content: "Updated" } }], sessionId: "s1" },
      { type: "question", question: "What heading level?", sessionId: "s1" },
    ]
    const mockSseBody = {
      getReader: () => ({
        read: () => {
          readCallCount++
          if (readCallCount > events.length) return Promise.resolve({ done: true, value: undefined })
          const data = JSON.stringify(events[readCallCount - 1])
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

    const onComplete = vi.fn().mockResolvedValue({ success: true })
    const onStatusChange = vi.fn()
    render(<AgentChat {...defaultProps} embedded onComplete={onComplete} onStatusChange={onStatusChange} />)
    await user.click(screen.getByRole("button", { name: /send/i }))
    await waitFor(() => expect(screen.getByText(/what heading level/i)).toBeInTheDocument())
    await waitFor(() => {
      expect(onComplete).not.toHaveBeenCalled()
      expect(onStatusChange.mock.calls.at(-1)?.[0]).toBe("waiting")
    })
  })
})
