import { describe, it, expect } from "vitest"
import { render } from "@testing-library/react"
import { CompilingDots } from "./compiling-dots"

describe("CompilingDots", () => {
  it("renders a canvas element", () => {
    const { container } = render(<CompilingDots />)
    const canvas = container.querySelector("canvas")
    expect(canvas).toBeInTheDocument()
  })

  it("canvas has correct class", () => {
    const { container } = render(<CompilingDots />)
    const canvas = container.querySelector("canvas")
    expect(canvas!.className).toContain("absolute inset-0")
  })
})
