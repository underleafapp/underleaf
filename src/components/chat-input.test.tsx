import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { ChatInput } from "./chat-input"

describe("ChatInput", () => {
  it("renders textarea and send button", () => {
    render(<ChatInput onSend={() => {}} />)
    expect(screen.getByPlaceholderText("Type a message...")).toBeInTheDocument()
    expect(screen.getByRole("button")).toBeInTheDocument()
  })

  it("disables button when input is empty", () => {
    render(<ChatInput onSend={() => {}} />)
    expect(screen.getByRole("button")).toBeDisabled()
  })

  it("enables button when input has text", async () => {
    const user = userEvent.setup()
    render(<ChatInput onSend={() => {}} />)
    const textarea = screen.getByPlaceholderText("Type a message...")
    await user.type(textarea, "hello")
    expect(screen.getByRole("button")).toBeEnabled()
  })

  it("calls onSend with trimmed text on submit", async () => {
    const onSend = vi.fn()
    const user = userEvent.setup()
    render(<ChatInput onSend={onSend} />)
    const textarea = screen.getByPlaceholderText("Type a message...")
    await user.type(textarea, "hello world")
    await user.click(screen.getByRole("button"))
    expect(onSend).toHaveBeenCalledWith("hello world")
  })

  it("calls onSend on Enter (without Shift)", async () => {
    const onSend = vi.fn()
    const user = userEvent.setup()
    render(<ChatInput onSend={onSend} />)
    const textarea = screen.getByPlaceholderText("Type a message...")
    await user.type(textarea, "test{Enter}")
    expect(onSend).toHaveBeenCalledWith("test")
  })

  it("clears input after sending", async () => {
    const onSend = vi.fn()
    const user = userEvent.setup()
    render(<ChatInput onSend={onSend} />)
    const textarea = screen.getByPlaceholderText("Type a message...")
    await user.type(textarea, "hello")
    await user.click(screen.getByRole("button"))
    expect(textarea).toHaveValue("")
  })

  it("does not send when disabled", async () => {
    const onSend = vi.fn()
    const user = userEvent.setup()
    render(<ChatInput onSend={onSend} disabled />)
    const textarea = screen.getByPlaceholderText("Type a message...")
    await user.type(textarea, "hello")
    await user.click(screen.getByRole("button"))
    expect(onSend).not.toHaveBeenCalled()
  })

  it("shows spinner when disabled", () => {
    render(<ChatInput onSend={() => {}} disabled />)
    const button = screen.getByRole("button")
    const spinner = button.querySelector("svg.animate-spin")
    expect(spinner).toBeTruthy()
  })
})
