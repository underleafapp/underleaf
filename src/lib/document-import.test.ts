import { describe, expect, it, vi, beforeEach } from "vitest"

const {
  mockExtractPdfStructure,
  mockExtractDocx,
} = vi.hoisted(() => ({
  mockExtractPdfStructure: vi.fn(),
  mockExtractDocx: vi.fn(),
}))

vi.mock("@/lib/pdf-import", () => ({
  extractPdfStructure: mockExtractPdfStructure,
}))

vi.mock("@/lib/docx-extract", () => ({
  extractDocx: mockExtractDocx,
}))

import { describeImportProgress, importDocument } from "./document-import"

if (typeof File.prototype.arrayBuffer === "undefined") {
  File.prototype.arrayBuffer = function () {
    return new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as ArrayBuffer)
      reader.readAsArrayBuffer(this)
    })
  }
}

const pdfFile = new File(["%PDF-1.4 fake"], "doc.pdf", { type: "application/pdf" })

describe("describeImportProgress", () => {
  it("labels each stage and includes percentages for multi-step work", () => {
    expect(describeImportProgress({ stage: "validating", completed: 0, total: 1 })).toBe("Validating file…")
    expect(describeImportProgress({ stage: "extracting", completed: 25, total: 200 })).toBe("Extracting structure… 13%")
    expect(describeImportProgress({ stage: "local-ocr", completed: 1, total: 4 })).toBe("Recovering scanned text… 25%")
    expect(describeImportProgress({ stage: "ready", completed: 1, total: 1 })).toBe("Finishing up…")
  })
})

describe("importDocument", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockExtractPdfStructure.mockResolvedValue({
      items: [{ kind: "paragraph", page: 1, confidence: "high", engine: "text", text: "hello" }],
      title: "doc",
      totalPages: 1,
      pages: [{ number: 1, engine: "text" }],
      warnings: [],
    })
  })

  it("runs local OCR inside extraction and forwards stage progress", async () => {
    const onProgress = vi.fn()
    await importDocument(pdfFile, { localOcr: true, onProgress })
    expect(mockExtractPdfStructure).toHaveBeenCalledWith(pdfFile, expect.objectContaining({
      localOcr: true,
      rasterizeFigures: true,
      useVision: false,
      isAuthenticated: false,
    }))
    const options = mockExtractPdfStructure.mock.calls[0][1]
    options.onStage?.("local-ocr", 2, 8)
    expect(onProgress).toHaveBeenCalledWith({ source: "pdf", stage: "local-ocr", completed: 2, total: 8 })
  })

  it("passes the abort signal through to extraction", async () => {
    const controller = new AbortController()
    await importDocument(pdfFile, { signal: controller.signal })
    expect(mockExtractPdfStructure).toHaveBeenCalledWith(pdfFile, expect.objectContaining({
      signal: controller.signal,
    }))
  })

  it("derives cloud OCR candidates from pages local recovery left failed", async () => {
    mockExtractPdfStructure.mockResolvedValue({
      items: [],
      title: "doc",
      totalPages: 2,
      pages: [
        { number: 1, engine: "text" },
        { number: 2, engine: "failed", confidence: "low", warnings: ["No selectable text layer was found."] },
      ],
      warnings: [{ code: "cloud-ocr-consent-required", severity: "info", message: "1 page(s) need optional cloud OCR reconstruction." }],
    })
    const onCloudOcrRequired = vi.fn()
    const result = await importDocument(pdfFile, { onCloudOcrRequired })
    expect(onCloudOcrRequired).toHaveBeenCalledWith([2])
    expect(result.warnings?.some((warning) => warning.code === "cloud-ocr-consent-required")).toBe(true)
  })

  it("does not request cloud OCR when every page resolved", async () => {
    const onCloudOcrRequired = vi.fn()
    await importDocument(pdfFile, { onCloudOcrRequired })
    expect(onCloudOcrRequired).not.toHaveBeenCalled()
  })
})
