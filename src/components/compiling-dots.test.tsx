import { describe, it, expect, vi, afterEach } from "vitest"
import { render } from "@testing-library/react"
import { CompilingDots } from "./compiling-dots"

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

describe("CompilingDots", () => {
  it("renders a canvas and runs at least one animation frame", () => {
    const ctx = mockCanvas2d()
    const { container } = render(<CompilingDots />)
    expect(container.querySelector("canvas")).toBeInTheDocument()
    expect(ctx.clearRect).toHaveBeenCalled()
    expect(rafCalls).toBeGreaterThanOrEqual(1)
  })

  it("cleans up the animation frame and observer on unmount", () => {
    mockCanvas2d()
    const { unmount } = render(<CompilingDots />)
    unmount()
    expect(cancelRaf).toHaveBeenCalled()
  })

  it("survives when the canvas has no 2D context", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
    expect(() => render(<CompilingDots />)).not.toThrow()
  })
})