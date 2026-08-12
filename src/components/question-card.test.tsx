import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { QuestionCard } from "./question-card"

describe("QuestionCard", () => {
  it("renders the question text", () => {
    render(<QuestionCard question="What is your favorite color?" onAnswer={vi.fn()} />)
    expect(screen.getByText("What is your favorite color?")).toBeInTheDocument()
  })

  it("submits a custom answer via the send button", async () => {
    const onAnswer = vi.fn()
    const user = userEvent.setup()
    render(<QuestionCard question="Any thoughts?" onAnswer={onAnswer} />)
    await user.type(screen.getByLabelText("Your answer"), "My thoughts")
    await user.click(screen.getByRole("button", { name: /send answer/i }))
    expect(onAnswer).toHaveBeenCalledWith("My thoughts")
  })

  it("submits a custom answer via the Enter key", async () => {
    const onAnswer = vi.fn()
    const user = userEvent.setup()
    render(<QuestionCard question="Any thoughts?" onAnswer={onAnswer} />)
    await user.type(screen.getByLabelText("Your answer"), "Via enter{enter}")
    expect(onAnswer).toHaveBeenCalledWith("Via enter")
  })

  it("does not submit an empty or whitespace answer", async () => {
    const onAnswer = vi.fn()
    const user = userEvent.setup()
    render(<QuestionCard question="Any thoughts?" onAnswer={onAnswer} />)
    await user.click(screen.getByRole("button", { name: /send answer/i }))
    expect(onAnswer).not.toHaveBeenCalled()
    await user.type(screen.getByLabelText("Your answer"), "   ")
    await user.click(screen.getByRole("button", { name: /send answer/i }))
    expect(onAnswer).not.toHaveBeenCalled()
  })

  it("answers via an option button when options are provided", async () => {
    const onAnswer = vi.fn()
    const user = userEvent.setup()
    render(<QuestionCard question="Pick one" options={["Red", "Blue"]} onAnswer={onAnswer} />)
    await user.click(screen.getByRole("button", { name: /^Red$/ }))
    expect(onAnswer).toHaveBeenCalledWith("Red")
  })

  it("shows the given answer once answered and hides the input", async () => {
    const { rerender } = render(
      <QuestionCard question="Pick one" options={["Red"]} onAnswer={vi.fn()} answered="Red" />,
    )
    expect(screen.getByText("Red")).toBeInTheDocument()
    expect(screen.queryByLabelText("Your answer")).not.toBeInTheDocument()
    rerender(<QuestionCard question="Pick one" options={["Red"]} onAnswer={vi.fn()} answered="" />)
    expect(screen.queryByLabelText("Your answer")).toBeInTheDocument()
  })

  it("does not answer when disabled", async () => {
    const onAnswer = vi.fn()
    const user = userEvent.setup()
    render(<QuestionCard question="Any thoughts?" onAnswer={onAnswer} disabled />)
    await user.type(screen.getByLabelText("Your answer"), "nope")
    await user.click(screen.getByRole("button", { name: /send answer/i }))
    expect(onAnswer).not.toHaveBeenCalled()
  })

  it("hides the custom input when custom answers are disallowed", () => {
    render(<QuestionCard question="Pick one" options={["A"]} allowCustom={false} onAnswer={vi.fn()} />)
    expect(screen.queryByLabelText("Your answer")).not.toBeInTheDocument()
  })

  it("does not submit while an IME composition is in progress", async () => {
    const onAnswer = vi.fn()
    const user = userEvent.setup()
    render(<QuestionCard question="Any thoughts?" onAnswer={onAnswer} />)
    const textarea = screen.getByLabelText("Your answer")
    await user.type(textarea, "composed")
    const event = new KeyboardEvent("keydown", {
      key: "Enter",
      shiftKey: false,
      bubbles: true,
      cancelable: true,
      isComposing: true,
    } as KeyboardEventInit)
    textarea.dispatchEvent(event)
    expect(onAnswer).not.toHaveBeenCalled()
  })
})