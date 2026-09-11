import { describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen } from "@testing-library/react"

import { InlineAiDiffReview } from "./inline-ai"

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

  it("calls onAccept when Keep is clicked or Meta+Enter is pressed", () => {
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

    // Test Meta+Enter shortcut
    fireEvent.keyDown(window, { key: "Enter", metaKey: true })
    expect(onAccept).toHaveBeenCalledTimes(2)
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

    // Test Escape shortcut
    fireEvent.keyDown(window, { key: "Escape" })
    expect(onReject).toHaveBeenCalledTimes(2)
  })
})
