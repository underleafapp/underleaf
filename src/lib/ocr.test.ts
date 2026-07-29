import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("tesseract.js", () => ({
  default: {
    createWorker: vi.fn(() =>
      Promise.resolve({
        recognize: vi.fn(() => Promise.resolve({ data: { text: "recognized text" } })),
        terminate: vi.fn(),
      })
    ),
  },
}))

vi.mock("@/lib/validation", () => ({
  isImageFile: (file: File) => file.type.startsWith("image/"),
}))

vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({
  default: "/mock/pdf.worker.min.mjs",
}))

vi.mock("react-pdf", () => ({
  pdfjs: {
    GlobalWorkerOptions: { workerSrc: "" },
    getDocument: vi.fn(() => ({
      promise: Promise.resolve({
        numPages: 2,
        getPage: vi.fn((n: number) => Promise.resolve({
          getViewport: () => ({ width: 100, height: 200 }),
          getTextContent: () => Promise.resolve({
            items: n === 1
              ? [{ str: "This is a long enough text that exceeds the hundred character threshold so PDF OCR fallback is not triggered" }]
              : [{ str: "And this is the second page content which also should be pretty long to make sure we have enough characters" }],
          }),
          render: () => ({ promise: Promise.resolve() }),
        })),
      }),
    })),
  },
}))

if (typeof File.prototype.arrayBuffer === "undefined") {
  File.prototype.arrayBuffer = function () {
    return new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as ArrayBuffer)
      reader.readAsArrayBuffer(this)
    })
  }
}

vi.mock("@/lib/docx-extract", () => ({
  extractDocx: vi.fn(() =>
    Promise.resolve({
      sections: [
        { heading: "Intro", content: "First section" },
        { heading: "Body", content: "Second section" },
      ],
    })
  ),
}))

import { extractFileText, enrichImageBlock, serverOcrImage, ocrImage } from "./ocr"

describe("ocr", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe("ocrImage", () => {
    it("returns recognized text from image", async () => {
      const file = new File(["fake"], "test.png", { type: "image/png" })
      const text = await ocrImage(file)
      expect(text).toBe("recognized text")
    })
  })

  describe("extractFileText", () => {
    it("extracts text from image file", async () => {
      const file = new File(["fake"], "photo.png", { type: "image/png" })
      const text = await extractFileText(file)
      expect(text).toBe("recognized text")
    })

    it("extracts text from PDF with sufficient content", async () => {
      const file = new File(["fake"], "doc.pdf", { type: "application/pdf" })
      const text = await extractFileText(file)
      expect(text).toContain("hundred character threshold")
      expect(text).toContain("second page content")
    })

    it("extracts text from DOCX file", async () => {
      const file = new File(["fake"], "doc.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })
      const text = await extractFileText(file)
      expect(text).toContain("Intro")
      expect(text).toContain("First section")
      expect(text).toContain("Body")
    })

    it("throws for unsupported file types", async () => {
      const file = new File(["fake"], "file.xyz", { type: "application/octet-stream" })
      await expect(extractFileText(file)).rejects.toThrow("Unsupported file type")
    })
  })

  describe("serverOcrImage", () => {
    it("returns text on successful response", async () => {
      global.fetch = vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ text: "server text" }),
        } as Response)
      ) as any
      const file = new File(["fake"], "test.png", { type: "image/png" })
      const text = await serverOcrImage(file)
      expect(text).toBe("server text")
    })

    it("returns null on non-ok response", async () => {
      global.fetch = vi.fn(() =>
        Promise.resolve({
          ok: false,
        } as Response)
      ) as any
      const file = new File(["fake"], "test.png", { type: "image/png" })
      const text = await serverOcrImage(file)
      expect(text).toBeNull()
    })

    it("returns null on network error", async () => {
      global.fetch = vi.fn(() => Promise.reject(new Error("Network error"))) as any
      const file = new File(["fake"], "test.png", { type: "image/png" })
      const text = await serverOcrImage(file)
      expect(text).toBeNull()
    })
  })

  describe("enrichImageBlock", () => {
    it("uses server OCR when authenticated and successful", async () => {
      global.fetch = vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ text: "server text" }),
        } as Response)
      ) as any
      const file = new File(["fake"], "test.png", { type: "image/png" })
      const result = await enrichImageBlock(file, true)
      expect(result.description).toBe("server text")
      expect(result.ocrText).toBe("server text")
    })

    it("falls back to local OCR when server returns null", async () => {
      global.fetch = vi.fn(() =>
        Promise.resolve({
          ok: false,
        } as Response)
      ) as any
      const file = new File(["fake"], "test.png", { type: "image/png" })
      const result = await enrichImageBlock(file, true)
      expect(result.description).toContain("Image contains text")
    })

    it("falls back to local OCR when server fails", async () => {
      global.fetch = vi.fn(() => Promise.reject(new Error("fail"))) as any
      const file = new File(["fake"], "test.png", { type: "image/png" })
      const result = await enrichImageBlock(file, true)
      expect(result.description).toContain("Image contains text")
    })
  })
})
