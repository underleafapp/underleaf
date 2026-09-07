import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

const { mockExtractTextFromPdf, mockCreateWorker, mockRecognize, mockTerminate } = vi.hoisted(() => ({
  mockExtractTextFromPdf: vi.fn(),
  mockCreateWorker: vi.fn(),
  mockRecognize: vi.fn(),
  mockTerminate: vi.fn(),
}))

vi.mock("tesseract.js", () => ({
  default: {
    createWorker: mockCreateWorker,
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
        destroy: vi.fn().mockResolvedValue(undefined),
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

vi.mock("@/lib/pdf-extract", () => ({
  extractTextFromPdf: mockExtractTextFromPdf,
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
      items: [
        { kind: "heading", level: 2, text: "Intro" },
        { kind: "paragraph", text: "First section" },
        { kind: "heading", level: 2, text: "Body" },
        { kind: "paragraph", text: "Second section" },
      ],
    })
  ),
}))

import {
  OCR_WORKER_IDLE_MS,
  extractAgentAttachmentText,
  extractFileText,
  enrichImageBlock,
  serverOcrImage,
  serverPdfOcr,
  ocrImage,
  terminateOcrWorker,
} from "./ocr"

const originalFetch = global.fetch

describe("ocr", () => {
  beforeEach(async () => {
    await terminateOcrWorker()
    vi.clearAllMocks()
    mockRecognize.mockResolvedValue({ data: { text: "recognized text" } })
    mockTerminate.mockResolvedValue(undefined)
    mockCreateWorker.mockImplementation(async () => ({
      recognize: mockRecognize,
      terminate: mockTerminate,
    }))
    global.fetch = originalFetch
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({} as CanvasRenderingContext2D)) as unknown as typeof HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback) {
      cb(new Blob([], { type: "image/png" }))
    }
    mockExtractTextFromPdf.mockResolvedValue({
      pages: [{ pageNumber: 1, text: "" }],
      totalPages: 1,
      title: "doc",
    })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe("ocrImage", () => {
    it("returns recognized text from image", async () => {
      const file = new File(["fake"], "test.png", { type: "image/png" })
      const text = await ocrImage(file)
      expect(text).toBe("recognized text")
    })

    it("reuses one worker for sequential and concurrent recognition", async () => {
      const file = new File(["fake"], "test.png", { type: "image/png" })
      await Promise.all([ocrImage(file), ocrImage(file)])
      await ocrImage(file)

      expect(mockCreateWorker).toHaveBeenCalledOnce()
      expect(mockRecognize).toHaveBeenCalledTimes(3)
      expect(mockTerminate).not.toHaveBeenCalled()
    })

    it("terminates only after the final active recognition finishes", async () => {
      let finishFirst!: () => void
      let finishSecond!: () => void
      mockRecognize
        .mockImplementationOnce(() => new Promise((resolve) => {
          finishFirst = () => resolve({ data: { text: "first" } })
        }))
        .mockImplementationOnce(() => new Promise((resolve) => {
          finishSecond = () => resolve({ data: { text: "second" } })
        }))
      const file = new File(["fake"], "test.png", { type: "image/png" })
      const first = ocrImage(file)
      const second = ocrImage(file)
      await vi.waitFor(() => expect(mockRecognize).toHaveBeenCalledTimes(2))

      window.dispatchEvent(new Event("pagehide"))
      expect(mockTerminate).not.toHaveBeenCalled()
      finishFirst()
      await first
      expect(mockTerminate).not.toHaveBeenCalled()
      finishSecond()
      await second
      expect(mockTerminate).toHaveBeenCalledOnce()
    })

    it("terminates after the idle timeout and recreates on later work", async () => {
      vi.useFakeTimers()
      const file = new File(["fake"], "test.png", { type: "image/png" })
      await ocrImage(file)
      await vi.advanceTimersByTimeAsync(OCR_WORKER_IDLE_MS)
      expect(mockTerminate).toHaveBeenCalledOnce()

      await ocrImage(file)
      expect(mockCreateWorker).toHaveBeenCalledTimes(2)
    })

    it("logs no operational failure when termination rejects and still recreates", async () => {
      const file = new File(["fake"], "test.png", { type: "image/png" })
      await ocrImage(file)
      mockTerminate.mockRejectedValueOnce(new Error("terminate failed"))
      await expect(terminateOcrWorker()).resolves.toBeUndefined()
      await expect(ocrImage(file)).resolves.toBe("recognized text")
      expect(mockCreateWorker).toHaveBeenCalledTimes(2)
    })
  })

  describe("extractFileText", () => {
    it("extracts text from image file", async () => {
      const file = new File(["fake"], "photo.png", { type: "image/png" })
      const text = await extractFileText(file)
      expect(text).toBe("recognized text")
    })

    it("extracts structured text from PDF with sufficient content", async () => {
      mockExtractTextFromPdf.mockResolvedValue({
        pages: [
          { pageNumber: 1, text: "## Introduction\nThis is a long enough text that exceeds the hundred character threshold so PDF OCR fallback is not triggered" },
          { pageNumber: 2, text: "And this is the second page content which also should be pretty long to make sure we have enough characters" },
        ],
        totalPages: 2,
        title: "doc",
      })
      const file = new File(["fake"], "doc.pdf", { type: "application/pdf" })
      const text = await extractFileText(file)
      expect(text).toContain("## Introduction")
      expect(text).toContain("hundred character threshold")
      expect(text).toContain("second page content")
    })

    it("uses server OCR for scanned PDFs when allowed", async () => {
      mockExtractTextFromPdf.mockResolvedValue({
        pages: [
          { pageNumber: 1, text: "" },
          { pageNumber: 2, text: "" },
        ],
        totalPages: 2,
        title: "scan",
      })
      global.fetch = vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ text: "server ocr text" }),
        } as Response)
      ) as any
      const file = new File(["fake"], "scan.pdf", { type: "application/pdf" })
      const text = await extractFileText(file, { useServerOcr: true })
      expect(text).toBe("server ocr text")
      expect(global.fetch).toHaveBeenCalledTimes(1)
    })

    it("uses server OCR when the text layer is too short", async () => {
      mockExtractTextFromPdf.mockResolvedValue({
        pages: [{ pageNumber: 1, text: "Hello" }],
        totalPages: 1,
        title: "tiny",
      })
      global.fetch = vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ text: "full text from server" }),
        } as Response)
      ) as any
      const file = new File(["fake"], "tiny.pdf", { type: "application/pdf" })
      const text = await extractFileText(file, { useServerOcr: true })
      expect(text).toBe("full text from server")
      expect(global.fetch).toHaveBeenCalledTimes(1)
    })

    it("falls back to local Tesseract when server OCR returns null", async () => {
      global.fetch = vi.fn(() =>
        Promise.resolve({
          ok: false,
          status: 400,
          headers: new Headers(),
        } as Response)
      ) as any
      const file = new File(["fake"], "scan.pdf", { type: "application/pdf" })
      const text = await extractFileText(file, { useServerOcr: true })
      expect(text).toContain("recognized text")
      expect(global.fetch).toHaveBeenCalledTimes(1)
    })

    it("skips server OCR when not allowed", async () => {
      global.fetch = vi.fn()
      const file = new File(["fake"], "scan.pdf", { type: "application/pdf" })
      const text = await extractFileText(file)
      expect(text).toContain("recognized text")
      expect(global.fetch).not.toHaveBeenCalled()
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

  describe("extractAgentAttachmentText", () => {
    it("uses cloud OCR for images without starting local OCR", async () => {
      global.fetch = vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ text: "cloud image text" }),
        } as Response)
      ) as any
      const file = new File(["fake"], "photo.png", { type: "image/png" })

      await expect(extractAgentAttachmentText(file)).resolves.toBe("cloud image text")
      expect(mockCreateWorker).not.toHaveBeenCalled()
    })

    it("fails a scanned PDF when cloud OCR cannot produce text instead of rendering pages locally", async () => {
      global.fetch = vi.fn(() =>
        Promise.resolve({ ok: false, status: 503, headers: new Headers() } as Response)
      ) as any
      const file = new File(["fake"], "scan.pdf", { type: "application/pdf" })

      await expect(extractAgentAttachmentText(file)).rejects.toThrow("Could not extract text from this scanned PDF")
      expect(mockCreateWorker).not.toHaveBeenCalled()
    })

    it("keeps a substantive PDF text layer local without running OCR", async () => {
      mockExtractTextFromPdf.mockResolvedValue({
        pages: [{ pageNumber: 1, text: "A".repeat(101) }],
        totalPages: 1,
        title: "text PDF",
      })
      const file = new File(["fake"], "text.pdf", { type: "application/pdf" })

      await expect(extractAgentAttachmentText(file)).resolves.toBe("A".repeat(101))
      expect(mockCreateWorker).not.toHaveBeenCalled()
      expect(global.fetch).toBe(originalFetch)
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
      expect(global.fetch).toHaveBeenCalledTimes(1)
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
      expect(global.fetch).toHaveBeenCalledTimes(1)
    })

    it("returns null immediately on non-retryable 4xx errors", async () => {
      global.fetch = vi.fn(() =>
        Promise.resolve({
          ok: false,
          status: 400,
          headers: new Headers(),
        } as Response)
      ) as any
      const file = new File(["fake"], "test.png", { type: "image/png" })
      const text = await serverOcrImage(file)
      expect(text).toBeNull()
      expect(global.fetch).toHaveBeenCalledTimes(1)
    })

    it("retries with backoff on 429 and succeeds", async () => {
      vi.useFakeTimers()
      global.fetch = vi.fn()
        .mockResolvedValueOnce({
          ok: false,
          status: 429,
          headers: new Headers(),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ text: "retried text" }),
        } as Response) as any
      const file = new File(["fake"], "test.png", { type: "image/png" })
      const promise = serverOcrImage(file)
      await vi.advanceTimersByTimeAsync(1000)
      const text = await promise
      expect(text).toBe("retried text")
      expect(global.fetch).toHaveBeenCalledTimes(2)
    })

    it("honors Retry-After header on 429", async () => {
      vi.useFakeTimers()
      const headers = new Headers()
      headers.set("retry-after", "5")
      global.fetch = vi.fn()
        .mockResolvedValueOnce({
          ok: false,
          status: 429,
          headers,
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ text: "after wait" }),
        } as Response) as any
      const file = new File(["fake"], "test.png", { type: "image/png" })
      const promise = serverOcrImage(file)
      await vi.advanceTimersByTimeAsync(4999)
      expect(global.fetch).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1)
      const text = await promise
      expect(text).toBe("after wait")
      expect(global.fetch).toHaveBeenCalledTimes(2)
    })

    it("caps Retry-After backoff at 10 seconds", async () => {
      vi.useFakeTimers()
      const headers = new Headers()
      headers.set("retry-after", "60")
      global.fetch = vi.fn()
        .mockResolvedValueOnce({
          ok: false,
          status: 429,
          headers,
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ text: "capped wait" }),
        } as Response) as any
      const file = new File(["fake"], "test.png", { type: "image/png" })
      const promise = serverOcrImage(file)
      await vi.advanceTimersByTimeAsync(10_000)
      const text = await promise
      expect(text).toBe("capped wait")
      expect(global.fetch).toHaveBeenCalledTimes(2)
    })

    it("retries on 503 twice then succeeds", async () => {
      vi.useFakeTimers()
      global.fetch = vi.fn()
        .mockResolvedValueOnce({
          ok: false,
          status: 503,
          headers: new Headers(),
        } as Response)
        .mockResolvedValueOnce({
          ok: false,
          status: 503,
          headers: new Headers(),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ text: "third time" }),
        } as Response) as any
      const file = new File(["fake"], "test.png", { type: "image/png" })
      const promise = serverOcrImage(file)
      await vi.advanceTimersByTimeAsync(3000)
      const text = await promise
      expect(text).toBe("third time")
      expect(global.fetch).toHaveBeenCalledTimes(3)
    })

    it("returns null after exhausting retries on persistent 503", async () => {
      vi.useFakeTimers()
      global.fetch = vi.fn(() =>
        Promise.resolve({
          ok: false,
          status: 503,
          headers: new Headers(),
        } as Response)
      ) as any
      const file = new File(["fake"], "test.png", { type: "image/png" })
      const promise = serverOcrImage(file)
      await vi.advanceTimersByTimeAsync(3000)
      const text = await promise
      expect(text).toBeNull()
      expect(global.fetch).toHaveBeenCalledTimes(3)
    })

    it("returns null on network error", async () => {
      vi.useFakeTimers()
      global.fetch = vi.fn(() => Promise.reject(new Error("Network error"))) as any
      const file = new File(["fake"], "test.png", { type: "image/png" })
      const promise = serverOcrImage(file)
      await vi.advanceTimersByTimeAsync(3000)
      const text = await promise
      expect(text).toBeNull()
      expect(global.fetch).toHaveBeenCalledTimes(3)
    })
  })

  describe("serverPdfOcr", () => {
    it("returns text on successful response", async () => {
      global.fetch = vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ text: "pdf server text" }),
        } as Response)
      ) as any
      const file = new File(["fake"], "scan.pdf", { type: "application/pdf" })
      const text = await serverPdfOcr(file)
      expect(text).toBe("pdf server text")
      expect(global.fetch).toHaveBeenCalledTimes(1)
    })

    it("retries on 429 and succeeds", async () => {
      vi.useFakeTimers()
      global.fetch = vi.fn()
        .mockResolvedValueOnce({
          ok: false,
          status: 429,
          headers: new Headers(),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ text: "retried pdf text" }),
        } as Response) as any
      const file = new File(["fake"], "scan.pdf", { type: "application/pdf" })
      const promise = serverPdfOcr(file)
      await vi.advanceTimersByTimeAsync(1000)
      const text = await promise
      expect(text).toBe("retried pdf text")
      expect(global.fetch).toHaveBeenCalledTimes(2)
    })

    it("returns null after exhausting retries", async () => {
      vi.useFakeTimers()
      global.fetch = vi.fn(() =>
        Promise.resolve({
          ok: false,
          status: 500,
          headers: new Headers(),
        } as Response)
      ) as any
      const file = new File(["fake"], "scan.pdf", { type: "application/pdf" })
      const promise = serverPdfOcr(file)
      await vi.advanceTimersByTimeAsync(3000)
      const text = await promise
      expect(text).toBeNull()
      expect(global.fetch).toHaveBeenCalledTimes(3)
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

    it("falls back to local OCR after server retries are exhausted", async () => {
      vi.useFakeTimers()
      global.fetch = vi.fn(() =>
        Promise.resolve({
          ok: false,
          status: 503,
          headers: new Headers(),
        } as Response)
      ) as any
      const file = new File(["fake"], "test.png", { type: "image/png" })
      const promise = enrichImageBlock(file, true)
      await vi.advanceTimersByTimeAsync(3000)
      const result = await promise
      expect(result.description).toContain("Image contains text")
      expect(global.fetch).toHaveBeenCalledTimes(3)
    })

    it("falls back to local OCR when server fails", async () => {
      vi.useFakeTimers()
      global.fetch = vi.fn(() => Promise.reject(new Error("fail"))) as any
      const file = new File(["fake"], "test.png", { type: "image/png" })
      const promise = enrichImageBlock(file, true)
      await vi.advanceTimersByTimeAsync(3000)
      const result = await promise
      expect(result.description).toContain("Image contains text")
    })
  })
})
