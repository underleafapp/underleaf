import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { ChatInput } from "./chat-input"

const getSendButton = () => screen.getByRole("button", { name: "Send message" })

describe("ChatInput", () => {
  it("renders textarea and send button", () => {
    render(<ChatInput onSend={() => {}} />)
    expect(screen.getByPlaceholderText("Type a message...")).toBeInTheDocument()
    expect(getSendButton()).toBeInTheDocument()
  })

  it("disables button when input is empty", () => {
    render(<ChatInput onSend={() => {}} />)
    expect(getSendButton()).toBeDisabled()
  })

  it("enables button when input has text", async () => {
    const user = userEvent.setup()
    render(<ChatInput onSend={() => {}} />)
    const textarea = screen.getByPlaceholderText("Type a message...")
    await user.type(textarea, "hello")
    expect(getSendButton()).toBeEnabled()
  })

  it("calls onSend with trimmed text on submit", async () => {
    const onSend = vi.fn()
    const user = userEvent.setup()
    render(<ChatInput onSend={onSend} />)
    const textarea = screen.getByPlaceholderText("Type a message...")
    await user.type(textarea, "hello world")
    await user.click(getSendButton())
    expect(onSend).toHaveBeenCalledWith("hello world", undefined)
  })

  it("calls onSend on Enter (without Shift)", async () => {
    const onSend = vi.fn()
    const user = userEvent.setup()
    render(<ChatInput onSend={onSend} />)
    const textarea = screen.getByPlaceholderText("Type a message...")
    await user.type(textarea, "test{Enter}")
    expect(onSend).toHaveBeenCalledWith("test", undefined)
  })

  it("clears input after sending", async () => {
    const onSend = vi.fn()
    const user = userEvent.setup()
    render(<ChatInput onSend={onSend} />)
    const textarea = screen.getByPlaceholderText("Type a message...")
    await user.type(textarea, "hello")
    await user.click(getSendButton())
    expect(textarea).toHaveValue("")
  })

  it("does not send when disabled", async () => {
    const onSend = vi.fn()
    const user = userEvent.setup()
    render(<ChatInput onSend={onSend} disabled />)
    const textarea = screen.getByPlaceholderText("Type a message...")
    await user.type(textarea, "hello")
    await user.click(getSendButton())
    expect(onSend).not.toHaveBeenCalled()
  })

  it("shows spinner when disabled", () => {
    render(<ChatInput onSend={() => {}} disabled />)
    const button = getSendButton()
    const spinner = button.querySelector("svg.animate-spin")
    expect(spinner).toBeTruthy()
  })

  it("calls onAuthRequired when locked model item is clicked", async () => {
    const onAuthRequired = vi.fn()
    const user = userEvent.setup()
    render(
      <ChatInput
        onSend={() => {}}
        userPlan="anonymous"
        hasOpenAiKey={false}
        modelPreference="gemini-3.5-flash-lite"
        modelName="Gemini 3.5 Flash Lite"
        onAuthRequired={onAuthRequired}
      />
    )

    const modelSelector = screen.getByRole("button", { name: /gemini 3.5 flash lite/i })
    await user.click(modelSelector)

    const lockedItem = await screen.findByText("GPT-5.4 Mini")
    await user.click(lockedItem)

    expect(onAuthRequired).toHaveBeenCalled()
  })

  it("calls onAuthRequired when model menu sign-in prompt is clicked", async () => {
    const onAuthRequired = vi.fn()
    const user = userEvent.setup()
    render(
      <ChatInput
        onSend={() => {}}
        userPlan="anonymous"
        hasOpenAiKey={false}
        modelPreference="gemini-3.5-flash-lite"
        modelName="Gemini 3.5 Flash Lite"
        onAuthRequired={onAuthRequired}
      />
    )

    const modelSelector = screen.getByRole("button", { name: /gemini 3.5 flash lite/i })
    await user.click(modelSelector)

    const signinPrompt = await screen.findByText(/Sign in/i)
    await user.click(signinPrompt)

    expect(onAuthRequired).toHaveBeenCalled()
  })

  it("renders a hidden file input for attachments", () => {
    render(<ChatInput onSend={() => {}} />)
    const fileInput = document.querySelector('input[type="file"]')
    expect(fileInput).toBeInTheDocument()
    expect(fileInput).toHaveClass("hidden")
  })

  it("disables all buttons when disabled", () => {
    render(<ChatInput onSend={() => {}} disabled />)
    const buttons = screen.getAllByRole("button")
    buttons.forEach(btn => expect(btn).toBeDisabled())
  })

  it("shows spinner indicator in send button when disabled", () => {
    render(<ChatInput onSend={() => {}} disabled />)
    const button = screen.getByRole("button", { name: "Send message" })
    expect(button.querySelector("svg")).toBeTruthy()
  })
})
