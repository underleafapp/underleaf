import { describe, it, expect } from "vitest"
import { render } from "@testing-library/react"
import { DotGridSpotlight } from "./dot-grid-spotlight"

describe("DotGridSpotlight", () => {
  it("renders a canvas", () => {
    const { container } = render(<DotGridSpotlight />)
    const canvas = container.querySelector("canvas")
    expect(canvas).toBeInTheDocument()
  })

  it("renders with canvas initially not ready", () => {
    const { container } = render(<DotGridSpotlight />)
    const canvas = container.querySelector("canvas")
    expect(canvas!.dataset.ready).toBe("false")
  })

  it("accepts custom dot color", () => {
    const { container } = render(<DotGridSpotlight dotColor="rgba(255,0,0,0.5)" />)
    const canvas = container.querySelector("canvas")
    expect(canvas).toBeInTheDocument()
  })

  it("renders with ambient mode", () => {
    const { container } = render(<DotGridSpotlight ambient />)
    const canvas = container.querySelector("canvas")
    expect(canvas).toBeInTheDocument()
  })
})
