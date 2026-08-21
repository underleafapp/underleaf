import { describe, it, expect, vi, beforeEach } from "vitest"

if (!File.prototype.arrayBuffer) {
  File.prototype.arrayBuffer = function () {
    return new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as ArrayBuffer)
      reader.readAsArrayBuffer(this)
    })
  }
}

const mockGetDocument = vi.fn()
const mockPdfJs = {
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: mockGetDocument,
}

vi.mock("react-pdf", () => ({
  pdfjs: mockPdfJs,
}))

vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({
  default: "/mock/pdf.worker.min.mjs",
}))

function makeMockPdf(pages: Array<Array<{ str: string; transform: number[]; height: number; fontName: string }>>) {
  return {
    destroy: vi.fn().mockResolvedValue(undefined),
    numPages: pages.length,
    getPage: (n: number) =>
      Promise.resolve({
        getViewport: () => ({ width: 600, height: 800, scale: 1, transform: [1, 0, 0, 1, 0, 0] }),
        getTextContent: () =>
          Promise.resolve({
            items: pages[n - 1],
          }),
      }),
  }
}

describe("extractTextFromPdf", () => {
  beforeEach(() => {
    mockGetDocument.mockReset()
  })

  it("extracts text from a single page PDF", async () => {
    mockGetDocument.mockReturnValue({
      promise: Promise.resolve(makeMockPdf([
        [{ str: "Hello", transform: [1, 0, 0, 1, 0, 100], height: 12, fontName: "Helvetica" },
         { str: "World", transform: [1, 0, 0, 1, 50, 100], height: 12, fontName: "Helvetica" }],
      ])),
    })

    const { extractTextFromPdf } = await import("./pdf-extract")
    const result = await extractTextFromPdf(
      new File(["fake-pdf"], "document.pdf", { type: "application/pdf" }),
    )

    expect(result.totalPages).toBe(1)
    expect(result.pages).toHaveLength(1)
    expect(result.pages[0].text).toContain("Hello World")
    expect(result.title).toBe("document")
  })

  it("extracts text from multi-page PDF", async () => {
    mockGetDocument.mockReturnValue({
      promise: Promise.resolve(makeMockPdf([
        [{ str: "Page 1 content", transform: [1, 0, 0, 1, 0, 100], height: 12, fontName: "Helvetica" }],
        [{ str: "Page 2 content", transform: [1, 0, 0, 1, 0, 100], height: 12, fontName: "Helvetica" }],
      ])),
    })

    const { extractTextFromPdf } = await import("./pdf-extract")
    const result = await extractTextFromPdf(
      new File(["data"], "test.pdf", { type: "application/pdf" }),
    )

    expect(result.totalPages).toBe(2)
    expect(result.pages[0].text).toContain("Page 1")
    expect(result.pages[1].text).toContain("Page 2")
  })

  it("handles pages with no text items", async () => {
    mockGetDocument.mockReturnValue({
      promise: Promise.resolve(makeMockPdf([[]])),
    })

    const { extractTextFromPdf } = await import("./pdf-extract")
    const result = await extractTextFromPdf(
      new File(["data"], "blank.pdf", { type: "application/pdf" }),
    )

    expect(result.pages[0].text).toBe("")
  })

  it("handles error during PDF loading", async () => {
    const destroy = vi.fn().mockResolvedValue(undefined)
    mockGetDocument.mockReturnValue({
      get promise() { return Promise.reject(new Error("Corrupt PDF")) },
      destroy,
    })

    const { extractTextFromPdf } = await import("./pdf-extract")
    await expect(
      extractTextFromPdf(new File(["corrupt"], "bad.pdf", { type: "application/pdf" })),
    ).rejects.toThrow("Corrupt PDF")
    expect(destroy).toHaveBeenCalledOnce()
  })

  it("detects bold fonts and formats as headings", async () => {
    mockGetDocument.mockReturnValue({
      promise: Promise.resolve(makeMockPdf([
        [{ str: "Bold Title", transform: [1, 0, 0, 1, 0, 100], height: 20, fontName: "Helvetica-Bold" },
         { str: "Regular", transform: [1, 0, 0, 1, 0, 85], height: 12, fontName: "Helvetica" }],
      ])),
    })

    const { extractTextFromPdf } = await import("./pdf-extract")
    const result = await extractTextFromPdf(
      new File(["data"], "styled.pdf", { type: "application/pdf" }),
    )

    expect(result.pages[0].text).toContain("## Bold Title")
    expect(result.pages[0].text).toContain("Regular")
  })

  it("joins same-line items into one line", async () => {
    mockGetDocument.mockReturnValue({
      promise: Promise.resolve(makeMockPdf([
        [{ str: "Hello", transform: [1, 0, 0, 1, 0, 100], height: 12, fontName: "Arial" },
         { str: " ", transform: [1, 0, 0, 1, 30, 100], height: 12, fontName: "Arial" },
         { str: "World", transform: [1, 0, 0, 1, 36, 100], height: 12, fontName: "Arial" }],
      ])),
    })

    const { extractTextFromPdf } = await import("./pdf-extract")
    const result = await extractTextFromPdf(
      new File(["data"], "test.pdf", { type: "application/pdf" }),
    )

    expect(result.pages[0].text).toContain("Hello World")
  })

  it("separates different y-position items into paragraphs", async () => {
    mockGetDocument.mockReturnValue({
      promise: Promise.resolve(makeMockPdf([
        [{ str: "Line A", transform: [1, 0, 0, 1, 0, 100], height: 12, fontName: "Arial" },
         { str: "Line B", transform: [1, 0, 0, 1, 0, 80], height: 12, fontName: "Arial" }],
      ])),
    })

    const { extractTextFromPdf } = await import("./pdf-extract")
    const result = await extractTextFromPdf(
      new File(["data"], "test.pdf", { type: "application/pdf" }),
    )

    expect(result.pages[0].text).toContain("Line A")
    expect(result.pages[0].text).toContain("Line B")
  })

  it("returns page numbers correctly", async () => {
    mockGetDocument.mockReturnValue({
      promise: Promise.resolve(makeMockPdf([
        [{ str: "First", transform: [1, 0, 0, 1, 0, 100], height: 12, fontName: "Arial" }],
        [{ str: "Second", transform: [1, 0, 0, 1, 0, 100], height: 12, fontName: "Arial" }],
        [{ str: "Third", transform: [1, 0, 0, 1, 0, 100], height: 12, fontName: "Arial" }],
      ])),
    })

    const { extractTextFromPdf } = await import("./pdf-extract")
    const result = await extractTextFromPdf(
      new File(["data"], "test.pdf", { type: "application/pdf" }),
    )

    expect(result.pages[0].pageNumber).toBe(1)
    expect(result.pages[1].pageNumber).toBe(2)
    expect(result.pages[2].pageNumber).toBe(3)
  })

  it("extracts title from filename", async () => {
    mockGetDocument.mockReturnValue({
      promise: Promise.resolve(makeMockPdf([[]])),
    })

    const { extractTextFromPdf } = await import("./pdf-extract")
    const result = await extractTextFromPdf(
      new File(["data"], "My Report.pdf", { type: "application/pdf" }),
    )

    expect(result.title).toBe("My Report")
  })
})
