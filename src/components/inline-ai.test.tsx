import { describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"

import { inlineAiService } from "@/features/inline-ai/inline-ai-service"
import { InlineAiDiffReview } from "@/features/inline-ai/inline-ai-diff-review"
import { InlineAiActions } from "./inline-ai"

describe("InlineAiDiffReview", () => {
  it("renders token-level inline diff by default", () => {
    const onAccept = vi.fn()
    const onReject = vi.fn()

    render(
      <InlineAiDiffReview
        original="The quick brown fox jumps over the lazy dog"
        proposed="The fast brown fox jumps over the sleepy dog"
        onAccept={onAccept}
        onReject={onReject}
      />
    )

    expect(screen.getByText("AI suggestion")).toBeInTheDocument()
    // "quick" should be struck through in red
    expect(screen.getByText("quick")).toBeInTheDocument()
    // "fast" should be added in green
    expect(screen.getByText("fast")).toBeInTheDocument()
    // "lazy" should be struck through in red
    expect(screen.getByText("lazy")).toBeInTheDocument()
    // "sleepy" should be added in green
    expect(screen.getByText("sleepy")).toBeInTheDocument()
  })

  it("toggles to Split comparison view", () => {
    render(
      <InlineAiDiffReview
        original="Before version"
        proposed="After version"
        onAccept={vi.fn()}
        onReject={vi.fn()}
      />
    )

    const splitBtn = screen.getByTitle("Split comparison")
    act(() => {
      splitBtn.click()
    })

    expect(screen.getByText("Original")).toBeInTheDocument()
    expect(screen.getByText("Proposed")).toBeInTheDocument()
    expect(screen.getByText("Before")).toBeInTheDocument()
    expect(screen.getByText("After")).toBeInTheDocument()
  })

  it("calls onAccept when Keep is clicked or Meta+Enter is pressed within its review", () => {
    const onAccept = vi.fn()
    render(
      <InlineAiDiffReview
        original="Old text"
        proposed="New text"
        onAccept={onAccept}
        onReject={vi.fn()}
      />
    )

    const keepBtn = screen.getByTitle("Keep changes (⌘Enter)")
    act(() => {
      keepBtn.click()
    })
    expect(onAccept).toHaveBeenCalledTimes(1)

    expect(screen.getByTestId("inline-ai-diff-review")).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: "Enter", metaKey: true })
    expect(onAccept).toHaveBeenCalledTimes(2)
  })

  it("does not let a proposal shortcut accept another visible proposal", () => {
    const first = vi.fn()
    const second = vi.fn()
    render(
      <>
        <InlineAiDiffReview original="First old" proposed="First new" onAccept={first} onReject={vi.fn()} />
        <InlineAiDiffReview original="Second old" proposed="Second new" onAccept={second} onReject={vi.fn()} />
      </>
    )

    fireEvent.keyDown(screen.getAllByTestId("inline-ai-diff-review")[0], { key: "Enter", ctrlKey: true })
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).not.toHaveBeenCalled()
  })

  it("does not apply a text proposal after an external edit changed its source", async () => {
    const run = vi.spyOn(inlineAiService, "run").mockResolvedValue({ result: "Suggested replacement" })
    const onResult = vi.fn()
    const { rerender } = render(<InlineAiActions text="Original text" onResult={onResult} />)

    fireEvent.click(screen.getByRole("button", { name: /rewrite/i }))
    await waitFor(() => expect(screen.getByTestId("inline-ai-diff-review")).toBeInTheDocument())
    rerender(<InlineAiActions text="Edited meanwhile" onResult={onResult} />)
    fireEvent.click(screen.getByTitle("Keep changes (⌘Enter)"))

    expect(onResult).not.toHaveBeenCalled()
    expect(screen.queryByTestId("inline-ai-diff-review")).not.toBeInTheDocument()
    run.mockRestore()
  })

  it("calls onReject when Reject is clicked or Escape is pressed", () => {
    const onReject = vi.fn()
    render(
      <InlineAiDiffReview
        original="Old text"
        proposed="New text"
        onAccept={vi.fn()}
        onReject={onReject}
      />
    )

    const rejectBtn = screen.getByTitle("Reject changes (Esc)")
    act(() => {
      rejectBtn.click()
    })
    expect(onReject).toHaveBeenCalledTimes(1)

    fireEvent.keyDown(screen.getByTestId("inline-ai-diff-review"), { key: "Escape" })
    expect(onReject).toHaveBeenCalledTimes(2)
  })
})
