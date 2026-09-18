import { describe, it, expect, vi } from "vitest"
import { render, screen, fireEvent } from "@testing-library/react"
import { ChatMessage, parseUserMessage } from "./chat-message"

describe("parseUserMessage", () => {
  it("returns original text when no attachments exist", () => {
    const result = parseUserMessage("Hello world!")
    expect(result.promptText).toBe("Hello world!")
    expect(result.attachments).toHaveLength(0)
  })

  it("parses single attachment with prompt", () => {
    const content = "Please review\n\n--- From: document.pdf ---\nSample file content"
    const result = parseUserMessage(content)
    expect(result.promptText).toBe("Please review")
    expect(result.attachments).toHaveLength(1)
    expect(result.attachments[0]).toEqual({
      filename: "document.pdf",
      text: "Sample file content",
    })
  })

  it("parses multiple attachments", () => {
    const content = "--- From: a.txt ---\nText A\n\n--- From: b.pdf ---\nText B"
    const result = parseUserMessage(content)
    expect(result.promptText).toBe("")
    expect(result.attachments).toHaveLength(2)
    expect(result.attachments[0]).toEqual({ filename: "a.txt", text: "Text A" })
    expect(result.attachments[1]).toEqual({ filename: "b.pdf", text: "Text B" })
  })

  it("preserves OCR text and extracts image preview when image marker is present", () => {
    const content = "Analyze this diagram\n\n--- From: diagram.png ---\nExtracted text from OCR\n--- Image: https://storage.talex.app/api/uploads/123 ---"
    const result = parseUserMessage(content)
    expect(result.promptText).toBe("Analyze this diagram")
    expect(result.attachments).toHaveLength(1)
    expect(result.attachments[0]).toEqual({
      filename: "diagram.png",
      text: "Extracted text from OCR",
      preview: "https://storage.talex.app/api/uploads/123",
    })
  })

  it("handles image attachments where OCR extracted no text", () => {
    const content = "--- From: photo.jpg ---\n--- Image: /api/uploads/photo-key ---"
    const result = parseUserMessage(content)
    expect(result.promptText).toBe("")
    expect(result.attachments).toHaveLength(1)
    expect(result.attachments[0]).toEqual({
      filename: "photo.jpg",
      text: "",
      preview: "/api/uploads/photo-key",
    })
  })
})

describe("ChatMessage", () => {
  it("renders user message", () => {
    render(<ChatMessage role="user" content="Hello!" />)
    expect(screen.getByText("Hello!")).toBeInTheDocument()
  })

  it("renders user message with attachment card", () => {
    const content = "Please summarize\n\n--- From: report.pdf ---\nLine 1\nLine 2"
    render(<ChatMessage role="user" content={content} />)
    expect(screen.getByText("Please summarize")).toBeInTheDocument()
    expect(screen.getByText("report.pdf")).toBeInTheDocument()
    
    expect(screen.getByText("Attachment")).toBeInTheDocument()
    expect(screen.queryByText("View text")).not.toBeInTheDocument()
  })

  it("renders assistant message with markdown", () => {
    render(<ChatMessage role="assistant" content="**bold** text" />)
    expect(screen.getByText("bold")).toBeInTheDocument()
    expect(screen.getByText("text")).toBeInTheDocument()
  })

  it("renders activity as a compact history marker", () => {
    render(<ChatMessage role="assistant" content="Adding content to the document" kind="activity" />)

    expect(screen.getByTestId("agent-activity-marker")).toHaveTextContent("Adding content to the document")
    expect(screen.queryByRole("button", { name: "Copy message" })).not.toBeInTheDocument()
  })

  it("highlights constant-like identifiers in assistant messages", () => {
    const { container } = render(<ChatMessage role="assistant" content="IMPORTANT NOTE: Set API_KEY or api_key before using HTTP_404." />)

    expect(screen.getByText("IMPORTANT")).toHaveClass("chat-token")
    expect(screen.getByText("NOTE")).toHaveClass("chat-token")
    expect(screen.getByText("API_KEY")).toHaveClass("chat-token")
    expect(screen.getByText("HTTP_404")).toHaveClass("chat-token")
    expect(container.textContent).toContain("api_key")
    expect(container.querySelectorAll(".chat-token")).toHaveLength(4)
  })

  it("renders empty content gracefully", () => {
    const { container } = render(<ChatMessage role="assistant" content="" />)
    expect(container.firstChild).toBeInTheDocument()
  })

  it("does not show blinking cursor indicator when isStreaming is true", () => {
    const { container } = render(<ChatMessage role="assistant" content="typing" isStreaming />)
    const spans = container.querySelectorAll("span.animate-pulse")
    expect(spans.length).toBe(0)
  })

  it("shows timestamp when provided", () => {
    const date = new Date("2024-01-15T10:30:00")
    render(<ChatMessage role="user" content="Hi" timestamp={date} />)
    expect(screen.getByText(/10:30/)).toBeInTheDocument()
  })

  it("renders code blocks with copy button", () => {
    const content = "```js\nconsole.log('hello')\n```"
    render(<ChatMessage role="assistant" content={content} />)
    const codeEl = screen.getByText(/console\.log/)
    expect(codeEl).toBeInTheDocument()
    const copyBtns = screen.getAllByRole("button", { name: "Copy message" })
    expect(copyBtns.length).toBeGreaterThanOrEqual(1)
  })

  it("renders reasoning content in assistant message", () => {
    const content = "Here is my answer"
    render(<ChatMessage role="assistant" content={content} reasoning="I considered both options" />)
    expect(screen.getByText("Here is my answer")).toBeInTheDocument()
    const reasoningBtn = screen.getByRole("button", { name: "Thought process" })
    expect(reasoningBtn).toBeInTheDocument()
    fireEvent.click(reasoningBtn)
    expect(screen.getByText(/I considered both/)).toBeInTheDocument()
  })

  it("copies message content to clipboard", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
      writable: true,
    })

    render(<ChatMessage role="assistant" content="Copy this text" />)
    const copyBtn = screen.getByRole("button", { name: "Copy message" })
    fireEvent.click(copyBtn)
    expect(writeText).toHaveBeenCalled()
  })

  it("renders attachments when provided", () => {
    const attachments = [{ filename: "test.pdf", text: "file content" }]
    render(<ChatMessage role="user" content="Check this" attachments={attachments} />)
    expect(screen.getByText("test.pdf")).toBeInTheDocument()
  })

  it("preserves genuine markdown checklists in assistant messages", () => {
    const content = "- [ ] First task\n- [x] Completed task"
    render(<ChatMessage role="assistant" content={content} />)
    expect(screen.getByText("First task")).toBeInTheDocument()
    expect(screen.getByText("Completed task")).toBeInTheDocument()
  })

  it("renders links with target=_blank and rel=noopener", () => {
    render(<ChatMessage role="assistant" content="[Underleaf](https://underleaf.dev)" />)
    const link = screen.getByRole("link", { name: "Underleaf" })
    expect(link).toHaveAttribute("target", "_blank")
    expect(link).toHaveAttribute("rel", "noopener noreferrer")
  })

  it("does not inject chat-token span into code blocks", () => {
    const { container } = render(<ChatMessage role="assistant" content="```sql\nSELECT * FROM table;\n```" />)
    const code = container.querySelector("code")
    expect(code).toBeInTheDocument()
    expect(code?.querySelector(".chat-token")).toBeNull()
  })

  it("renders insert button for image attachments and calls onInsertAttachment", () => {
    const onInsertAttachment = vi.fn()
    const attachments = [{ filename: "screenshot.png", preview: "https://example.com/screenshot.png" }]
    render(
      <ChatMessage
        role="user"
        content="Here is a screenshot"
        attachments={attachments}
        onInsertAttachment={onInsertAttachment}
      />
    )
    const insertBtn = screen.getByRole("button", { name: "Insert" })
    expect(insertBtn).toBeInTheDocument()
    fireEvent.click(insertBtn)
    expect(onInsertAttachment).toHaveBeenCalledWith(attachments[0])
  })
})
