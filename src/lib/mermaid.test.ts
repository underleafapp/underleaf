import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

const { mermaidMock } = vi.hoisted(() => ({
  mermaidMock: {
    initialize: vi.fn(),
    render: vi.fn(),
  },
}))

vi.mock("mermaid", () => ({ default: mermaidMock }))

import {
  MermaidRenderError,
  renderMermaid,
  getSvgViewBox,
  containsForeignObject,
  mermaidSvgToFile,
  svgToPngBlob,
  isMermaidTheme,
} from "./mermaid"

const FLOWCHART = "flowchart LR\n  A --> B"
const SVG_SAMPLE =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200" width="320" height="200"><style>.a{fill:#fff}</style><g></g></svg>'

beforeEach(() => {
  mermaidMock.initialize.mockReset()
  mermaidMock.render.mockReset()
  mermaidMock.render.mockResolvedValue({ svg: SVG_SAMPLE })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("renderMermaid", () => {
  it('B10: removes temporary error DOM on rejection and after a subsequent valid render', async () => {
    mermaidMock.render.mockImplementationOnce(async (_id, _source, container) => {
      container.innerHTML = '<svg data-audit-mermaid-error="true"></svg>'
      throw new Error('Invalid diagram')
    })
    await expect(renderMermaid('broken')).rejects.toThrow('Invalid diagram')
    expect(document.querySelector('[data-audit-mermaid-error]')).toBeNull()
    mermaidMock.render.mockResolvedValueOnce({ svg: SVG_SAMPLE })
    await renderMermaid(FLOWCHART)
    expect(document.querySelector('[data-audit-mermaid-error]')).toBeNull()
  })
  it("renders a diagram and returns the svg with parsed viewBox", async () => {
    const result = await renderMermaid(FLOWCHART, "neutral")
    expect(result.svg).toBe(SVG_SAMPLE)
    expect(result.viewBox).toEqual({ width: 320, height: 200 })
    expect(mermaidMock.initialize).toHaveBeenCalledWith(
      expect.objectContaining({
        theme: "neutral",
        startOnLoad: false,
        securityLevel: "strict",
        // Labels must be native SVG text: Typst's SVG renderer (usvg) drops
        // HTML labels inside <foreignObject> from the PDF.
        htmlLabels: false,
      })
    )
  })

  it("serializes concurrent renders so they never overlap", async () => {
    let inFlight = 0
    let maxInFlight = 0
    mermaidMock.render.mockImplementation(async () => {
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      await Promise.resolve()
      inFlight--
      return { svg: SVG_SAMPLE }
    })
    await Promise.all([
      renderMermaid("a", "forest"),
      renderMermaid("b", "forest"),
      renderMermaid("c", "forest"),
    ])
    expect(maxInFlight).toBe(1)
    expect(mermaidMock.render).toHaveBeenCalledTimes(3)
  })

  it("wraps render failures in MermaidRenderError", async () => {
    mermaidMock.render.mockRejectedValue(new Error("Parse error on line 2"))
    await expect(renderMermaid(FLOWCHART, "dark")).rejects.toBeInstanceOf(MermaidRenderError)
    await expect(renderMermaid(FLOWCHART, "dark")).rejects.toThrow("Parse error on line 2")
  })

  it("rejects empty source without invoking mermaid", async () => {
    await expect(renderMermaid("   ")).rejects.toBeInstanceOf(MermaidRenderError)
    expect(mermaidMock.render).not.toHaveBeenCalled()
  })

  it("falls back to the default theme for unknown themes", async () => {
    await renderMermaid(FLOWCHART, "banana")
    expect(mermaidMock.initialize).toHaveBeenCalledWith(expect.objectContaining({ theme: "default" }))
  })

  it("generates a fresh mermaid-prefixed render id per call", async () => {
    vi.stubGlobal("crypto", {
      randomUUID: vi.fn().mockReturnValueOnce("aaaaaaaa-0000-4000-8000-000000000000").mockReturnValueOnce("bbbbbbbb-0000-4000-8000-000000000000"),
    })
    try {
      await renderMermaid("a", "neutral")
      await renderMermaid("b", "neutral")
    } finally {
      vi.unstubAllGlobals()
    }
    const ids = mermaidMock.render.mock.calls.map((call) => call[0])
    expect(ids).toHaveLength(2)
    expect(ids[0]).toMatch(/^mermaid-/)
    expect(ids[0]).not.toBe(ids[1])
  })
})

describe("getSvgViewBox", () => {
  it("parses a valid viewBox", () => {
    expect(getSvgViewBox('<svg viewBox="0 0 100 50"></svg>')).toEqual({ width: 100, height: 50 })
    expect(getSvgViewBox('<svg viewBox=\'0 0 12.5 7.25\'></svg>')).toEqual({ width: 12.5, height: 7.25 })
  })

  it("returns null for missing or degenerate viewBoxes", () => {
    expect(getSvgViewBox("<svg></svg>")).toBeNull()
    expect(getSvgViewBox('<svg viewBox="0 0 0 0"></svg>')).toBeNull()
    expect(getSvgViewBox('<svg viewBox="0 0 -5 -5"></svg>')).toBeNull()
    expect(getSvgViewBox("not an svg")).toBeNull()
  })
})

describe("containsForeignObject", () => {
  it("detects html labels that Typst's svg renderer cannot draw", () => {
    const htmlLabels = '<svg><g><foreignObject><div>label</div></foreignObject></g></svg>'
    expect(containsForeignObject(htmlLabels)).toBe(true)
  })

  it("is case-insensitive", () => {
    expect(containsForeignObject("<foreignobject/>")).toBe(true)
    expect(containsForeignObject("<FOREIGNOBJECT/>")).toBe(true)
  })

  it("returns false for plain text-based svgs", () => {
    expect(containsForeignObject('<svg><text x="10">label</text></svg>')).toBe(false)
    expect(containsForeignObject("<svg></svg>")).toBe(false)
  })
})

describe("mermaidSvgToFile", () => {
  it("creates an svg file with the correct mime type", () => {
    const file = mermaidSvgToFile(SVG_SAMPLE)
    expect(file.type).toBe("image/svg+xml")
    expect(file.name).toBe("diagram.svg")
  })
})

describe("isMermaidTheme", () => {
  it("accepts only known themes", () => {
    for (const theme of ["default", "neutral", "forest", "dark"]) {
      expect(isMermaidTheme(theme)).toBe(true)
    }
    expect(isMermaidTheme("banana")).toBe(false)
    expect(isMermaidTheme(undefined)).toBe(false)
    expect(isMermaidTheme(42)).toBe(false)
  })
})

describe("svgToPngBlob", () => {
  const originalGetContext = HTMLCanvasElement.prototype.getContext
  const originalToBlob = HTMLCanvasElement.prototype.toBlob

  let drawImage: ReturnType<typeof vi.fn>
  let fillRect: ReturnType<typeof vi.fn>
  let toBlobCb: ReturnType<typeof vi.fn>

  beforeEach(() => {
    drawImage = vi.fn()
    fillRect = vi.fn()
    toBlobCb = vi.fn()
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      fillStyle: "",
      fillRect,
      drawImage,
    })) as any
    HTMLCanvasElement.prototype.toBlob = toBlobCb as any

    class FakeImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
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

  it("rasterizes svg to a png blob with a white background", async () => {
    toBlobCb.mockImplementation((cb: (blob: Blob | null) => void) =>
      cb(new Blob(["png"], { type: "image/png" }))
    )
    const blob = await svgToPngBlob(SVG_SAMPLE, { targetWidth: 320 })
    expect(blob.type).toBe("image/png")
    expect(fillRect).toHaveBeenCalledWith(0, 0, 320, 200)
    expect(drawImage).toHaveBeenCalledTimes(1)
    expect(URL.createObjectURL).toHaveBeenCalled()
    expect(URL.revokeObjectURL).toHaveBeenCalled()
  })

  it("rejects when the image fails to decode", async () => {
    class FailingImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(_value: string) {
        queueMicrotask(() => this.onerror?.())
      }
    }
    vi.stubGlobal("Image", FailingImage)
    await expect(svgToPngBlob(SVG_SAMPLE)).rejects.toBeInstanceOf(MermaidRenderError)
  })

  it("rejects when the canvas cannot produce png data", async () => {
    toBlobCb.mockImplementation((cb: (blob: Blob | null) => void) => cb(null))
    await expect(svgToPngBlob(SVG_SAMPLE)).rejects.toThrow("produced no data")
  })
})
