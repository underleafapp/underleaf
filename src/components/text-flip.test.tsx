import { describe, it, expect } from "vitest"
import { render, screen } from "@testing-library/react"
import { TextFlip } from "./text-flip"

describe("TextFlip", () => {
  it("renders the first child", () => {
    render(
      <TextFlip>
        <span>First</span>
        <span>Second</span>
      </TextFlip>,
    )
    expect(screen.getByText("First")).toBeInTheDocument()
  })

  it("renders without playing animation", () => {
    render(
      <TextFlip play={false}>
        <span>Static</span>
        <span>Static</span>
      </TextFlip>,
    )
    expect(screen.getByText("Static")).toBeInTheDocument()
  })

  it("uses custom className", () => {
    const { container } = render(
      <TextFlip className="custom-class">
        <span>Styled</span>
        <span>Styled</span>
      </TextFlip>,
    )
    const element = container.querySelector(".custom-class")
    expect(element).toBeInTheDocument()
  })
})
