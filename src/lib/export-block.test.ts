import { describe, it, expect, vi, beforeEach } from "vitest"
import { canExportBlock, canExportBlockSvg, compileBlockSource, cleanTypstSvg, downscaleForEmbedding } from "./export-block"
import { defaultPdfOptions } from "./pdf-options"
import type { Block } from "@/types/block"

const { mockCompressImage } = vi.hoisted(() => ({ mockCompressImage: vi.fn() }))

vi.mock("@/lib/image-compression", () => ({
  compressImage: mockCompressImage,
}))

function block(type: Block["type"], data: Record<string, unknown> = {}): Block {
  return { id: "b1", type, data: data as any }
}

describe("canExportBlock", () => {
  it("allows content blocks", () => {
    for (const type of ["cover", "section", "code", "image", "problem", "table", "appendix", "math", "barchart", "mermaid", "drawing", "callout", "blockquote", "definition", "contact", "experience", "education", "project", "shape", "list", "footnote"] as const) {
      expect(canExportBlock(block(type))).toBe(true)
    }
  })

  it("rejects document-structural blocks", () => {
    for (const type of ["toc", "hr", "pagebreak", "ref", "bibliography"] as const) {
      expect(canExportBlock(block(type))).toBe(false)
    }
  })
})

describe("canExportBlockSvg", () => {
  it("allows text/diagram blocks", () => {
    expect(canExportBlockSvg(block("section", { heading: "H" }))).toBe(true)
    expect(canExportBlockSvg(block("mermaid", { source: "flowchart LR" }))).toBe(true)
    expect(canExportBlockSvg(block("math", { equation: "x" }))).toBe(true)
  })

  it("rejects images and erased drawings", () => {
    expect(canExportBlockSvg(block("image", { file: null, preview: "" }))).toBe(false)
    expect(canExportBlockSvg(block("drawing", { strokes: [{ id: 1, pen: "pen", color: "#000", size: 2, opacity: 1, points: [[0, 0]], erase: true }] }))).toBe(false)
  })

  it("allows plain drawings", () => {
    expect(canExportBlockSvg(block("drawing", { strokes: [{ id: 1, pen: "pen", color: "#000", size: 2, opacity: 1, points: [[0, 0], [10, 10]] }] }))).toBe(true)
  })
})

describe("compileBlockSource", () => {
  it("emits a content-sized page and block output for a section", () => {
    const source = compileBlockSource(block("section", { heading: "Intro", content: "Hello **world**" }), defaultPdfOptions)
    expect(source).toContain("#set page(width:")
    expect(source).toContain("height: auto")
    expect(source).toContain("#set heading(numbering: none)")
    expect(source).toContain("= Intro")
    expect(source).toContain("Hello #strong[world]")
  })

  it("renders code blocks inside the syntax-highlighting scope", () => {
    const source = compileBlockSource(block("code", { language: "python", code: "print(1)" }), defaultPdfOptions)
    expect(source).toContain("#show raw.where(block: true)")
    expect(source).toContain("print(1)")
  })

  it("renders block math as display math", () => {
    const source = compileBlockSource(block("math", { equation: "a^2 + b^2", isBlock: true, caption: "" }), defaultPdfOptions)
    expect(source).toContain("$ a^2 + b^2 $")
  })

  it("uses zero margin for media blocks", () => {
    const source = compileBlockSource(block("mermaid", { source: "flowchart LR", caption: "", alignment: "center", width: "100%", theme: "default" }), defaultPdfOptions)
    expect(source).toContain("margin: 0pt")
  })
})

describe("cleanTypstSvg", () => {
  it("removes script nodes and event handlers", () => {
    const svg = `<svg width="100" height="50" onclick="alert(1)"><script>alert('x')</script><g><rect width="10" height="10"/></g></svg>`
    const cleaned = cleanTypstSvg(svg)
    expect(cleaned).not.toContain("<script")
    expect(cleaned).not.toContain("onclick")
    expect(cleaned).toContain("<rect")
  })

  it("falls back to regex stripping when parsing fails", () => {
    const svg = `not-svg <script>bad()</script>`
    expect(cleanTypstSvg(svg)).not.toContain("<script")
  })
})

describe("downscaleForEmbedding", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("resizes large raster files before embedding", async () => {
    const file = new File([new Uint8Array(1024)], "photo.png", { type: "image/png" })
    const resized = new File([new Uint8Array(10)], "resized.png", { type: "image/png" })
    mockCompressImage.mockResolvedValue(resized)
    const out = await downscaleForEmbedding(file)
    expect(mockCompressImage).toHaveBeenCalledWith(file, { maxWidth: 1600, quality: 0.85 })
    expect(out).toBe(resized)
  })

  it("keeps the original when resizing does not shrink it", async () => {
    const file = new File([new Uint8Array(10)], "small.png", { type: "image/png" })
    const resized = new File([new Uint8Array(10)], "resized.png", { type: "image/png" })
    mockCompressImage.mockResolvedValue(resized)
    const out = await downscaleForEmbedding(file)
    expect(out).toBe(file)
  })
})
