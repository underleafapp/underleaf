import { describe, expect, it, vi, beforeEach } from "vitest"
import { OPS } from "pdfjs-dist"

const {
  mockGetDocument,
  mockRasterizeRegion,
  mockExtractScannedPages,
} = vi.hoisted(() => ({
  mockGetDocument: vi.fn(),
  mockRasterizeRegion: vi.fn(),
  mockExtractScannedPages: vi.fn(),
}))

vi.mock("react-pdf", () => ({
  pdfjs: { GlobalWorkerOptions: {}, getDocument: mockGetDocument },
}))

vi.mock("./raster", () => ({
  rasterizeRegion: mockRasterizeRegion,
}))

vi.mock("./vision", () => ({
  extractScannedPages: mockExtractScannedPages,
}))

import { extractPdfStructure } from "./index"

if (typeof File.prototype.arrayBuffer === "undefined") {
  File.prototype.arrayBuffer = function () {
    return new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as ArrayBuffer)
      reader.readAsArrayBuffer(this)
    })
  }
}

const LONG_TEXT =
  "This is a long enough text that exceeds the hundred character threshold so PDF OCR fallback is not triggered"
const LONG_TEXT_2 =
  "And this is the second page content which also should be pretty long to make sure we have enough characters"

function mockPage(opts: { text?: string; textItems?: { str: string; transform: number[]; width?: number; height?: number; fontName?: string }[]; viewportTransform?: number[]; ops?: { fn: number; args: unknown[] }[] }) {
  return {
    getViewport: () => ({ width: 600, height: 800, scale: 1, transform: opts.viewportTransform ?? [1, 0, 0, 1, 0, 0] }),
    getTextContent: () =>
      Promise.resolve({
        items: opts.textItems ?? (opts.text
          ? [{ str: opts.text, transform: [12, 0, 0, 12, 20, 20], width: 100, height: 12, fontName: "f1" }]
          : []),
      }),
    getOperatorList: () =>
      Promise.resolve({
        fnArray: (opts.ops ?? []).map((o) => o.fn),
        argsArray: (opts.ops ?? []).map((o) => o.args),
      }),
    render: () => ({ promise: Promise.resolve() }),
  }
}

function mockDoc(pages: ReturnType<typeof mockPage>[]) {
  mockGetDocument.mockReturnValue({
    promise: Promise.resolve({
      destroy: vi.fn().mockResolvedValue(undefined),
      numPages: pages.length,
      getPage: vi.fn(async (n: number) => pages[n - 1]),
    }),
  })
}

const file = new File(["%PDF-1.4 fake"], "doc.pdf", { type: "application/pdf" })

describe("extractPdfStructure", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRasterizeRegion.mockImplementation(async () => ({
      file: new File(["img"], "fig.png", { type: "image/png" }),
      preview: "blob:mock-fig",
    }))
    mockExtractScannedPages.mockImplementation(async (_file: File, { pageNumbers }: { pageNumbers: number[] }) => ({
      items: pageNumbers.map((p: number) => ({
        kind: "paragraph" as const,
        text: `vision page ${p}`,
        page: p,
        confidence: "medium" as const,
        engine: "vision" as const,
      })),
      blankPages: [],
      failedPages: [],
    }))
  })

  it("extracts a text-layer PDF entirely locally", async () => {
    mockDoc([mockPage({ text: LONG_TEXT }), mockPage({ text: LONG_TEXT_2 })])
    const result = await extractPdfStructure(file)
    expect(result.title).toBe("doc")
    expect(result.totalPages).toBe(2)
    expect(result.items).toHaveLength(2)
    expect(result.items[0]).toMatchObject({ kind: "paragraph", page: 1, engine: "text" })
    expect(result.pages).toEqual([
      { number: 1, engine: "text" },
      { number: 2, engine: "text" },
    ])
    expect(mockExtractScannedPages).not.toHaveBeenCalled()
  })

  it("orders text using the page viewport rather than raw PDF coordinates", async () => {
    mockDoc([mockPage({
      viewportTransform: [1, 0, 0, -1, 0, 800],
      textItems: [
        { str: "bottom", transform: [12, 0, 0, 12, 20, 100], width: 80, height: 12, fontName: "f1" },
        { str: "middle", transform: [12, 0, 0, 12, 20, 430], width: 80, height: 12, fontName: "f1" },
        { str: "top", transform: [12, 0, 0, 12, 20, 760], width: 60, height: 12, fontName: "f1" },
      ],
    })])
    const result = await extractPdfStructure(file, { rasterizeFigures: false })
    expect(result.items[0]).toMatchObject({ kind: "paragraph", text: "top middle bottom" })
  })

  it("marks scanned pages as failed when vision is disabled", async () => {
    mockDoc([mockPage({ text: LONG_TEXT }), mockPage({})])
    const result = await extractPdfStructure(file, { rasterizeFigures: false })
    expect(result.pages).toEqual([
      { number: 1, engine: "text" },
      { number: 2, engine: "failed", confidence: "low", warnings: ["No selectable text layer was found."] },
    ])
    expect(result.items).toHaveLength(1)
  })

  it("runs the vision engine for scanned pages when enabled and authenticated", async () => {
    mockDoc([mockPage({ text: LONG_TEXT }), mockPage({})])
    const result = await extractPdfStructure(file, {
      rasterizeFigures: false,
      useVision: true,
      isAuthenticated: true,
    })
    expect(mockExtractScannedPages).toHaveBeenCalledWith(file, expect.objectContaining({
      pageNumbers: [2],
      isAuthenticated: true,
    }))
    expect(result.items).toHaveLength(2)
    expect(result.items[1]).toMatchObject({ page: 2, engine: "vision", text: "vision page 2" })
    expect(result.pages).toEqual([
      { number: 1, engine: "text" },
      { number: 2, engine: "vision" },
    ])
  })

  it("does not run vision for unauthenticated users", async () => {
    mockDoc([mockPage({}), mockPage({})])
    await extractPdfStructure(file, { rasterizeFigures: false, useVision: true, isAuthenticated: false })
    expect(mockExtractScannedPages).not.toHaveBeenCalled()
  })

  it("rasterizes figures and interleaves them at their vertical reading position", async () => {
    const figureOp = { fn: OPS.paintImageXObject, args: ["img1", 200, 150] }
    mockDoc([mockPage({ text: LONG_TEXT, ops: [figureOp] })])
    const result = await extractPdfStructure(file, { rasterizeFigures: true })
    expect(mockRasterizeRegion).toHaveBeenCalledTimes(1)
    expect(result.items).toHaveLength(2)
    // The figure's region (y = -150..0) sits above the text line (y = 20),
    // so it must sort before the paragraph.
    expect(result.items[0]).toMatchObject({
      kind: "image",
      page: 1,
      engine: "text",
      width: 200,
      height: 150,
    })
    expect(result.items[0].kind === "image" && result.items[0].file?.name).toBe("fig.png")
    expect(result.items[1]).toMatchObject({ kind: "paragraph", text: LONG_TEXT })
  })

  it("places a figure between the caption above it and the body below it", async () => {
    const figureAbove = { fn: OPS.paintImageXObject, args: ["img1", 200, 150] }
    const shift = { fn: OPS.transform, args: [1, 0, 0, 1, 0, 500] }
    const figureBelow = { fn: OPS.paintImageXObject, args: ["img2", 200, 150] }
    mockDoc([mockPage({ text: LONG_TEXT, ops: [figureAbove, shift, figureBelow] })])
    const result = await extractPdfStructure(file, { rasterizeFigures: true })
    expect(result.items.map((i) => i.kind)).toEqual(["image", "paragraph", "image"])
    expect(result.items[1]).toMatchObject({ kind: "paragraph", text: LONG_TEXT })
  })

  it("treats short real-text pages as usable text (no vision upload)", async () => {
    mockDoc([mockPage({ text: "See Figure 3" })])
    const result = await extractPdfStructure(file, {
      rasterizeFigures: false,
      useVision: true,
      isAuthenticated: true,
    })
    expect(mockExtractScannedPages).not.toHaveBeenCalled()
    expect(result.pages).toEqual([{ number: 1, engine: "text" }])
    expect(result.items).toHaveLength(1)
    expect(result.items[0]).toMatchObject({ kind: "paragraph", text: "See Figure 3" })
  })

  it("routes digit-only pages to the vision engine", async () => {
    mockDoc([mockPage({ text: "1 2 3 4 5" })])
    const result = await extractPdfStructure(file, {
      rasterizeFigures: false,
      useVision: true,
      isAuthenticated: true,
    })
    expect(mockExtractScannedPages).toHaveBeenCalledWith(file, expect.objectContaining({ pageNumbers: [1] }))
    expect(result.pages).toEqual([{ number: 1, engine: "vision" }])
  })

  it("reports progress per page", async () => {
    mockDoc([mockPage({ text: LONG_TEXT }), mockPage({ text: LONG_TEXT_2 })])
    const progress: number[] = []
    await extractPdfStructure(file, { onProgress: (p, total) => progress.push(p * 100 + total) })
    expect(progress).toEqual([102, 202])
  })

  it("merges vision items into reading order by page", async () => {
    mockDoc([mockPage({}), mockPage({ text: LONG_TEXT }), mockPage({})])
    const result = await extractPdfStructure(file, {
      rasterizeFigures: false,
      useVision: true,
      isAuthenticated: true,
    })
    expect(result.items.map((i) => i.page)).toEqual([1, 2, 3])
    expect(result.items[1]).toMatchObject({ page: 2, engine: "text" })
    expect(result.pages).toEqual([
      { number: 1, engine: "vision" },
      { number: 2, engine: "text" },
      { number: 3, engine: "vision" },
    ])
  })
})
