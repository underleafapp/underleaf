import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import {
  DRAWING_BOARD,
  DrawingRenderError,
  renderDrawingSvg,
  drawingSvgToFile,
  rasterizeDrawingToPng,
  sanitizeStrokes,
  strokeIdAdvanceCount,
  advanceStrokeIdCounter,
  hasEraseStrokes,
} from "./drawing"

const { mockNextId } = vi.hoisted(() => {
  let counter = 0
  return {
    mockNextId: vi.fn(() => ++counter),
  }
})

// The real drawesome modules (toSvg/toPng) are needed for the render tests,
// but the id counter is replaced so advanceStrokeIdCounter can be asserted
// without depending on cross-test module state.
vi.mock("drawesome", async () => {
  const actual = await vi.importActual<typeof import("drawesome")>("drawesome")
  return { ...actual, nextId: mockNextId }
})

const penStroke = (id: number, overrides: Record<string, unknown> = {}) => ({
  id,
  pen: "pen",
  color: "#111111",
  size: 6,
  opacity: 1,
  points: [[0, 0, 0.5], [10, 10, 0.5], [20, 5, 0.5]],
  ...overrides,
})

describe("renderDrawingSvg", () => {
  it("draws default-ink strokes in the page's ink and leaves chosen colors alone", () => {
    const { svg } = renderDrawingSvg([penStroke(1), penStroke(2, { color: "#e03131" })], undefined, { ink: "#e7e9ee" })
    expect(svg).toContain('fill="#e7e9ee"')
    expect(svg).toContain('fill="#e03131"')
    expect(svg).not.toContain('fill="#111111"')
  })

  it("serializes strokes to a static svg with the board viewBox", () => {
    const { svg, viewBox } = renderDrawingSvg([penStroke(1)])
    expect(viewBox).toEqual({ width: 800, height: 600 })
    expect(svg).toContain(`viewBox="0 0 800 600"`)
    expect(svg).toContain("<path")
    expect(svg).toContain(`fill="#111111"`)
  })

  it("does not paint a background rect when the background is null", () => {
    const { svg } = renderDrawingSvg([penStroke(1)])
    expect(svg).not.toContain("<rect")
  })

  it("keeps eraser passes as masks", () => {
    const { svg } = renderDrawingSvg([penStroke(1), penStroke(2, { erase: true })])
    expect(svg).toContain("<mask")
  })

  it("renders empty strokes to an empty body", () => {
    const { svg } = renderDrawingSvg([])
    expect(svg).toContain("viewBox")
    expect(svg).not.toContain("<path")
  })

  it("returns an empty body for non-array input", () => {
    const { svg } = renderDrawingSvg(undefined as unknown)
    expect(svg).not.toContain("<path")
  })

  it("drops malformed strokes instead of failing", () => {
    const { svg } = renderDrawingSvg([
      penStroke(1),
      { id: "not-a-number", pen: "pen", color: "#000", size: 1, opacity: 1, points: [[0, 0, 1]] },
      { id: 3, pen: "pen", color: "#000", size: "big", opacity: 1, points: [[0, 0, 1]] },
      { id: 4, pen: "pen", color: "#000", size: 1, opacity: 1, points: [[0, 0]] },
      "garbage" as unknown,
    ])
    expect(svg).toContain(`<path`)
    expect(svg).not.toContain("not-a-number")
  })

  it("throws a typed error for an invalid board", () => {
    expect(() => renderDrawingSvg([], { w: 0, h: 600 })).toThrow(DrawingRenderError)
    expect(() => renderDrawingSvg([], { w: Number.NaN, h: 600 })).toThrow(DrawingRenderError)
  })
})

describe("sanitizeStrokes", () => {
  it("returns an empty array for non-array input", () => {
    expect(sanitizeStrokes(null)).toEqual([])
    expect(sanitizeStrokes({})).toEqual([])
  })

  it("keeps only structurally valid strokes", () => {
    const out = sanitizeStrokes([
      penStroke(1),
      { id: 2, pen: "pen", color: "#000", size: 1, opacity: 1, points: [[0]] },
      { id: 3, pen: "pen", color: "#000", size: 1, opacity: 1, points: [[0, 0, 1], [1, 1, Number.NaN]] },
    ])
    expect(out).toHaveLength(1)
  })
})

describe("drawingSvgToFile", () => {
  it("wraps the svg in a file with the right mime type", () => {
    const file = drawingSvgToFile("<svg/>")
    expect(file.type).toBe("image/svg+xml")
    expect(file.name).toBe("drawing.svg")
  })
})

describe("rasterizeDrawingToPng", () => {
  const originalGetContext = HTMLCanvasElement.prototype.getContext
  const originalToBlob = HTMLCanvasElement.prototype.toBlob

  let drawImage: ReturnType<typeof vi.fn>
  let toBlobCb: ReturnType<typeof vi.fn>

  beforeEach(() => {
    drawImage = vi.fn()
    toBlobCb = vi.fn()
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({ drawImage })) as any
    HTMLCanvasElement.prototype.toBlob = toBlobCb as any

    class FakeImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      crossOrigin: string | null = null
      set src(_value: string) {
        queueMicrotask(() => this.onload?.())
      }
    }
    vi.stubGlobal("Image", FakeImage)
  })

  afterEach(() => {
    HTMLCanvasElement.prototype.getContext = originalGetContext
    HTMLCanvasElement.prototype.toBlob = originalToBlob
  })

  it("rasterizes strokes to a png file scaled by the requested factor", async () => {
    toBlobCb.mockImplementation((cb: (blob: Blob | null) => void) =>
      cb(new Blob(["png"], { type: "image/png" }))
    )
    const file = await rasterizeDrawingToPng([penStroke(1)], DRAWING_BOARD, 3)
    expect(file.type).toBe("image/png")
    expect(file.name).toBe("drawing.png")
    expect(drawImage).toHaveBeenCalledTimes(1)
  })

  it("throws a typed error when the canvas cannot produce data", async () => {
    toBlobCb.mockImplementation((cb: (blob: Blob | null) => void) => cb(null))
    await expect(rasterizeDrawingToPng([penStroke(1)])).rejects.toBeInstanceOf(DrawingRenderError)
  })

  it("throws a typed error when the image fails to decode", async () => {
    class FailingImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(_value: string) {
        queueMicrotask(() => this.onerror?.())
      }
    }
    vi.stubGlobal("Image", FailingImage)
    await expect(rasterizeDrawingToPng([penStroke(1)])).rejects.toBeInstanceOf(DrawingRenderError)
  })
})

describe("strokeIdAdvanceCount", () => {
  beforeEach(() => {
    mockNextId.mockClear()
  })

  it("returns the highest stored id", () => {
    expect(strokeIdAdvanceCount([penStroke(1), penStroke(7)])).toBe(7)
    expect(strokeIdAdvanceCount([penStroke(1)])).toBe(1)
  })

  it("returns 0 for blank or non-array input", () => {
    expect(strokeIdAdvanceCount([])).toBe(0)
    expect(strokeIdAdvanceCount(undefined)).toBe(0)
    expect(strokeIdAdvanceCount("garbage")).toBe(0)
  })

  it("ignores strokes without numeric ids", () => {
    expect(strokeIdAdvanceCount([{ ...penStroke(1), id: "oops" }, penStroke(3)])).toBe(3)
    expect(strokeIdAdvanceCount([{ ...penStroke(1), id: Number.NaN }])).toBe(0)
  })

  it("reports large valid ids", () => {
    expect(strokeIdAdvanceCount([penStroke(1_000_001)])).toBe(1_000_001)
  })

  it("ignores fractional ids because Drawesome only allocates integers", () => {
    expect(strokeIdAdvanceCount([penStroke(2.5), penStroke(3)])).toBe(3)
  })
})

describe("advanceStrokeIdCounter", () => {
  beforeEach(() => {
    mockNextId.mockClear()
  })

  it("walks the counter past the highest stored id", () => {
    advanceStrokeIdCounter([penStroke(1), penStroke(5)])
    expect(mockNextId).toHaveBeenCalledTimes(5)
  })

  it("does nothing for a blank drawing", () => {
    advanceStrokeIdCounter([])
    expect(mockNextId).not.toHaveBeenCalled()
  })

  it("reserves only new ids after drawing updates instead of replaying the full maximum", () => {
    advanceStrokeIdCounter([penStroke(1), penStroke(5)])
    expect(mockNextId).toHaveBeenCalledTimes(0)

    // When an update reports id 6, reserving the new high watermark consumes
    // only its following slot, not ids 1–6 again.
    advanceStrokeIdCounter([penStroke(1), penStroke(5), penStroke(6)])
    expect(mockNextId).toHaveBeenCalledTimes(1)
  })

  it("reserves a later-mounted drawing above the shared watermark", () => {
    advanceStrokeIdCounter([penStroke(12)])
    expect(mockNextId).toHaveBeenCalledTimes(6)
  })

  it("does not synchronously replay an untrusted huge persisted id", () => {
    advanceStrokeIdCounter([penStroke(Number.MAX_SAFE_INTEGER)])
    expect(mockNextId).not.toHaveBeenCalled()
  })
})

describe("hasEraseStrokes", () => {
  it("detects eraser passes", () => {
    expect(hasEraseStrokes([penStroke(1, { erase: true })])).toBe(true)
    expect(hasEraseStrokes([penStroke(1), penStroke(2, { erase: true }), penStroke(3)])).toBe(true)
  })

  it("returns false without eraser passes", () => {
    expect(hasEraseStrokes([penStroke(1)])).toBe(false)
    expect(hasEraseStrokes([])).toBe(false)
    expect(hasEraseStrokes(undefined)).toBe(false)
    expect(hasEraseStrokes("garbage")).toBe(false)
  })

  it("ignores non-boolean erase flags", () => {
    expect(hasEraseStrokes([{ ...penStroke(1), erase: "yes" }])).toBe(false)
  })
})
