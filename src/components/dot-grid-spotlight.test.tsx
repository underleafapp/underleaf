import { describe, it, expect, vi, afterEach } from "vitest"
import { fireEvent, render } from "@testing-library/react"
import { DotGridSpotlight } from "./dot-grid-spotlight"

function mockCanvas2d() {
  const ctx = {
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    fillStyle: "",
    globalAlpha: 1,
    scale: vi.fn(),
  } as unknown as CanvasRenderingContext2D
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx)
  return ctx
}

let rafCalls = 0
vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
  rafCalls += 1
  if (rafCalls === 1) cb(0)
  return rafCalls
})
const cancelRaf = vi.fn()
vi.stubGlobal("cancelAnimationFrame", cancelRaf)

afterEach(() => {
  vi.restoreAllMocks()
  rafCalls = 0
  cancelRaf.mockClear()
})

describe("DotGridSpotlight", () => {
  it("renders a canvas and runs an animation frame", () => {
    const ctx = mockCanvas2d()
    const { container } = render(<DotGridSpotlight />)
    const canvas = container.querySelector("canvas")
    expect(canvas).toBeInTheDocument()
    expect(ctx.clearRect).toHaveBeenCalled()
  })

  it("starts in the unready state", () => {
    mockCanvas2d()
    const { container } = render(<DotGridSpotlight />)
    const canvas = container.querySelector("canvas")!
    expect(canvas.getAttribute("data-ready")).toBe("false")
  })

  it("responds to mouse move and leave", () => {
    const ctx = mockCanvas2d()
    const { container } = render(<DotGridSpotlight />)
    const canvas = container.querySelector("canvas")!
    expect(() => {
      fireEvent.mouseMove(canvas, { clientX: 40, clientY: 30 })
      fireEvent.mouseLeave(canvas)
    }).not.toThrow()
    expect(ctx.arc).toHaveBeenCalled()
  })

  it("cleans up listeners and cancels the frame on unmount", () => {
    mockCanvas2d()
    const { unmount } = render(<DotGridSpotlight />)
    unmount()
    expect(cancelRaf).toHaveBeenCalled()
  })

  it("sets a default cursor when ambient is enabled", () => {
    mockCanvas2d()
    const { container } = render(<DotGridSpotlight ambient />)
    const canvas = container.querySelector("canvas")!
    expect(canvas.style.cursor).toBe("default")
  })

  it("survives when the canvas has no 2D context", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
    expect(() => render(<DotGridSpotlight />)).not.toThrow()
  })
})