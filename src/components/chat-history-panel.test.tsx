import { describe, expect, it, vi, beforeEach } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"

const mocks = vi.hoisted(() => ({
  useChatSessions: vi.fn(),
}))

vi.mock("@/hooks/use-chat-sessions", () => ({
  useChatSessions: mocks.useChatSessions,
}))

import { ChatHistoryPanel } from "./chat-history-panel"

describe("ChatHistoryPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.useChatSessions.mockReturnValue({
      data: [
        { id: "session-1", title: "Research outline", updatedAt: Date.now() },
        { id: "session-2", title: "Polish introduction", updatedAt: Date.now() - 86_400_000 },
      ],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    })
  })

  it("lists the current document's conversations and marks the active one", () => {
    render(
      <ChatHistoryPanel
        draftId="draft-1"
        activeSessionId="session-1"
        onSelectSession={vi.fn()}
        onNewChat={vi.fn()}
      />,
    )

    expect(mocks.useChatSessions).toHaveBeenCalledWith("draft-1")
    expect(screen.getByRole("button", { name: /^Research outline/ })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("button", { name: /^Polish introduction/ })).not.toHaveAttribute("aria-current")
  })

  it("opens a selected conversation and starts a new chat", () => {
    const onSelectSession = vi.fn()
    const onNewChat = vi.fn()
    render(
      <ChatHistoryPanel
        draftId="draft-1"
        activeSessionId={null}
        onSelectSession={onSelectSession}
        onNewChat={onNewChat}
      />,
    )

    fireEvent.click(screen.getByRole("button", { name: /^Research outline/ }))
    fireEvent.click(screen.getByRole("button", { name: "New chat" }))

    expect(onSelectSession).toHaveBeenCalledWith("session-1")
    expect(onNewChat).toHaveBeenCalledTimes(1)
  })

  it("shows an empty state when no conversations exist", () => {
    mocks.useChatSessions.mockReturnValue({ data: [], isLoading: false, isError: false, refetch: vi.fn() })

    render(
      <ChatHistoryPanel
        draftId="draft-1"
        onSelectSession={vi.fn()}
        onNewChat={vi.fn()}
      />,
    )

    expect(screen.getByText("No previous chats")).toBeInTheDocument()
    expect(screen.getByText("Start a conversation with the agent and it will appear here.")).toBeInTheDocument()
  })
})
