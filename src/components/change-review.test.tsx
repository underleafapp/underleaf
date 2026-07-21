import { describe, it, expect, vi } from "vitest"
import { render, screen, fireEvent } from "@testing-library/react"
import { ChangeReview } from "./change-review"
import type { ChangeRecord } from "./change-diff"
import type { Block } from "@/types/block"

function block(id: string, overrides?: Partial<Block>): Block {
  return { id, type: "section", data: { heading: "Test", content: "" }, name: undefined, ...overrides } as Block
}

function makeChange(overrides: Partial<ChangeRecord> = {}): ChangeRecord {
  return {
    id: "r1",
    operation: "added",
    blockId: "b1",
    blockType: "section",
    after: block("b1"),
    before: block("b1"),
    ...overrides,
  }
}

describe("ChangeReview", () => {
  it("renders summary with change count", () => {
    render(<ChangeReview changes={[makeChange()]} onAcceptAll={vi.fn()} onRejectAll={vi.fn()} />)
    expect(screen.getByText(/1 change/)).toBeInTheDocument()
  })

  it("renders summary with breakdown", () => {
    render(
      <ChangeReview
        changes={[
          makeChange({ id: "1", operation: "added" }),
          makeChange({ id: "2", operation: "removed" }),
          makeChange({ id: "3", operation: "modified" }),
          makeChange({ id: "4", operation: "reordered" }),
        ]}
        onAcceptAll={vi.fn()}
        onRejectAll={vi.fn()}
      />,
    )
    expect(screen.getByText(/4 changes/)).toBeInTheDocument()
    expect(screen.getByText(/\+1/)).toBeInTheDocument()
    expect(screen.getByText(/\-1/)).toBeInTheDocument()
    expect(screen.getByText(/~1/)).toBeInTheDocument()
    expect(screen.getByText(/↻1/)).toBeInTheDocument()
  })

  it("renders accept and reject buttons", () => {
    render(<ChangeReview changes={[makeChange()]} onAcceptAll={vi.fn()} onRejectAll={vi.fn()} />)
    expect(screen.getByText("Accept all")).toBeInTheDocument()
    expect(screen.getByText("Reject all")).toBeInTheDocument()
  })

  it("calls onAcceptAll when accept button clicked", () => {
    const onAcceptAll = vi.fn()
    render(<ChangeReview changes={[makeChange()]} onAcceptAll={onAcceptAll} onRejectAll={vi.fn()} />)
    fireEvent.click(screen.getByText("Accept all"))
    expect(onAcceptAll).toHaveBeenCalledOnce()
  })

  it("calls onRejectAll when reject button clicked", () => {
    const onRejectAll = vi.fn()
    render(<ChangeReview changes={[makeChange()]} onAcceptAll={vi.fn()} onRejectAll={onRejectAll} />)
    fireEvent.click(screen.getByText("Reject all"))
    expect(onRejectAll).toHaveBeenCalledOnce()
  })

  it("toggles expansion on header click", () => {
    render(<ChangeReview changes={[makeChange()]} onAcceptAll={vi.fn()} onRejectAll={vi.fn()} />)
    expect(screen.queryByText("section")).not.toBeInTheDocument()
    fireEvent.click(screen.getByText(/1 change/))
    expect(screen.getByText("section")).toBeInTheDocument()
  })

  it("renders empty changes gracefully", () => {
    const { container } = render(<ChangeReview changes={[]} onAcceptAll={vi.fn()} onRejectAll={vi.fn()} />)
    expect(container.textContent).toContain("0 change")
  })
})
