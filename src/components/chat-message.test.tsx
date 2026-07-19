import { describe, it, expect } from "vitest"
import { render, screen } from "@testing-library/react"
import { ChatMessage } from "./chat-message"

describe("ChatMessage", () => {
  it("renders user message", () => {
    render(<ChatMessage role="user" content="Hello!" />)
    expect(screen.getByText("Hello!")).toBeInTheDocument()
  })

  it("renders assistant message with markdown", () => {
    render(<ChatMessage role="assistant" content="**bold** text" />)
    expect(screen.getByText("bold")).toBeInTheDocument()
    expect(screen.getByText("text")).toBeInTheDocument()
  })

  it("renders empty content gracefully", () => {
    const { container } = render(<ChatMessage role="assistant" content="" />)
    expect(container.firstChild).toBeInTheDocument()
  })

  it("shows streaming indicator when isStreaming is true", () => {
    const { container } = render(<ChatMessage role="assistant" content="typing" isStreaming />)
    const spans = container.querySelectorAll("span.animate-pulse")
    expect(spans.length).toBeGreaterThan(0)
  })

  it("shows timestamp when provided", () => {
    const date = new Date("2024-01-15T10:30:00")
    render(<ChatMessage role="user" content="Hi" timestamp={date} />)
    expect(screen.getByText(/10:30/)).toBeInTheDocument()
  })
})
