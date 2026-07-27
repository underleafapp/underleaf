import { describe, it, expect, vi } from "vitest"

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

describe("extractTextFromPdf", () => {
  it("extracts text from a single page PDF", async () => {
    mockGetDocument.mockReturnValue({
      promise: Promise.resolve({
        numPages: 1,
        getPage: () =>
          Promise.resolve({
            getTextContent: () =>
              Promise.resolve({
                items: [
                  { str: "Hello", transform: [1, 0, 0, 1, 0, 100], height: 12, fontName: "Helvetica" },
                  { str: "World", transform: [1, 0, 0, 1, 50, 100], height: 12, fontName: "Helvetica" },
                ],
              }),
          }),
      }),
    })

    const { extractTextFromPdf } = await import("./pdf-extract")
    const file = new File(["fake-pdf"], "document.pdf", { type: "application/pdf" })
    const result = await extractTextFromPdf(file)

    expect(result.totalPages).toBe(1)
    expect(result.pages).toHaveLength(1)
    expect(result.pages[0].text).toContain("Hello World")
    expect(result.title).toBe("document")
  })

  it("extracts text from multi-page PDF", async () => {
    mockGetDocument.mockReturnValue({
      promise: Promise.resolve({
        numPages: 2,
        getPage: (n: number) =>
          Promise.resolve({
            getTextContent: () =>
              Promise.resolve({
                items: [
                  { str: `Page ${n} content`, transform: [1, 0, 0, 1, 0, 100], height: 12, fontName: "Helvetica" },
                ],
              }),
          }),
      }),
    })

    const { extractTextFromPdf } = await import("./pdf-extract")
    const result = await extractTextFromPdf(new File(["data"], "test.pdf", { type: "application/pdf" }))

    expect(result.totalPages).toBe(2)
    expect(result.pages[0].text).toContain("Page 1")
    expect(result.pages[1].text).toContain("Page 2")
  })

  it("returns empty pages array for empty PDF", async () => {
    mockGetDocument.mockReturnValue({
      promise: Promise.resolve({
        numPages: 0,
        getPage: () => Promise.reject(new Error("No pages")),
      }),
    })

    const { extractTextFromPdf } = await import("./pdf-extract")
    const result = await extractTextFromPdf(new File(["data"], "empty.pdf", { type: "application/pdf" }))

    expect(result.totalPages).toBe(0)
    expect(result.pages).toHaveLength(0)
  })

  it("handles pages with no text items", async () => {
    mockGetDocument.mockReturnValue({
      promise: Promise.resolve({
        numPages: 1,
        getPage: () =>
          Promise.resolve({
            getTextContent: () => Promise.resolve({ items: [] }),
          }),
      }),
    })

    const { extractTextFromPdf } = await import("./pdf-extract")
    const result = await extractTextFromPdf(new File(["data"], "blank.pdf", { type: "application/pdf" }))

    expect(result.pages[0].text).toBe("")
  })

  it("handles error during PDF loading", async () => {
    mockGetDocument.mockReturnValue({
      promise: Promise.reject(new Error("Corrupt PDF")),
    })

    const { extractTextFromPdf } = await import("./pdf-extract")
    await expect(
      extractTextFromPdf(new File(["corrupt"], "bad.pdf", { type: "application/pdf" })),
    ).rejects.toThrow("Corrupt PDF")
  })
})

describe("isBoldFont", () => {
  it("detects bold fonts", async () => {
    const { extractTextFromPdf } = await import("./pdf-extract")

    mockGetDocument.mockReturnValue({
      promise: Promise.resolve({
        numPages: 1,
        getPage: () =>
          Promise.resolve({
            getTextContent: () =>
              Promise.resolve({
                items: [
                  { str: "Bold Title", transform: [1, 0, 0, 1, 0, 100], height: 16, fontName: "Helvetica-Bold" },
                  { str: "Regular", transform: [1, 0, 0, 1, 0, 85], height: 12, fontName: "Helvetica" },
                ],
              }),
          }),
      }),
    })

    const result = await extractTextFromPdf(new File(["data"], "styled.pdf", { type: "application/pdf" }))
    expect(result.pages[0].text).toContain("## Bold Title")
    expect(result.pages[0].text).toContain("Regular")
  })
})

describe("output format", () => {
  it("joins same-line items into one line", async () => {
    mockGetDocument.mockReturnValue({
      promise: Promise.resolve({
        numPages: 1,
        getPage: () =>
          Promise.resolve({
            getTextContent: () =>
              Promise.resolve({
                items: [
                  { str: "Hello", transform: [1, 0, 0, 1, 0, 100], height: 12, fontName: "Arial" },
                  { str: " ", transform: [1, 0, 0, 1, 30, 100], height: 12, fontName: "Arial" },
                  { str: "World", transform: [1, 0, 0, 1, 36, 100], height: 12, fontName: "Arial" },
                ],
              }),
          }),
      }),
    })

    const { extractTextFromPdf } = await import("./pdf-extract")
    const result = await extractTextFromPdf(new File(["data"], "test.pdf", { type: "application/pdf" }))
    expect(result.pages[0].text).toContain("Hello   World")
  })

  it("separates different y-position items into paragraphs", async () => {
    mockGetDocument.mockReturnValue({
      promise: Promise.resolve({
        numPages: 1,
        getPage: () =>
          Promise.resolve({
            getTextContent: () =>
              Promise.resolve({
                items: [
                  { str: "Line A", transform: [1, 0, 0, 1, 0, 100], height: 12, fontName: "Arial" },
                  { str: "Line B", transform: [1, 0, 0, 1, 0, 80], height: 12, fontName: "Arial" },
                ],
              }),
          }),
      }),
    })

    const { extractTextFromPdf } = await import("./pdf-extract")
    const result = await extractTextFromPdf(new File(["data"], "test.pdf", { type: "application/pdf" }))
    expect(result.pages[0].text).toContain("Line A")
    expect(result.pages[0].text).toContain("Line B")
  })
})
