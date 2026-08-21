import { describe, expect, it } from "vitest"
import {
  MAX_IMPORT_DOCX_BYTES,
  MAX_IMPORT_PDF_BYTES,
  validateImportFile,
} from "@/lib/import-validation"

describe("validateImportFile", () => {
  it("requires a PDF signature even when the extension and MIME type match", async () => {
    const result = await validateImportFile(new File(["not a pdf"], "paper.pdf", { type: "application/pdf" }))
    expect(result.source).toBe("pdf")
    expect(result.error).toContain("valid PDF")
  })

  it("accepts a PDF with a valid signature", async () => {
    const result = await validateImportFile(new File(["%PDF-1.7\n"], "paper.pdf", { type: "application/octet-stream" }))
    expect(result).toEqual({ source: "pdf", error: null })
  })

  it("rejects DOCX files that are not ZIP archives", async () => {
    const result = await validateImportFile(new File(["MZ\x00\x00"], "paper.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }))
    expect(result.source).toBe("docx")
    expect(result.error).toContain("DOCX archive")
  })

  it("accepts all valid empty and non-empty ZIP signatures", async () => {
    for (const signature of ["PK\x03\x04", "PK\x05\x06", "PK\x07\x08"]) {
      const result = await validateImportFile(new File([signature], "paper.docx"))
      expect(result.error).toBeNull()
    }
  })

  it("rejects empty, unsupported, and oversized files", async () => {
    expect((await validateImportFile(new File([], "empty.pdf"))).error).toContain("empty")
    expect((await validateImportFile(new File(["x"], "paper.txt"))).error).toContain("Unsupported")

    const oversizedPdf = {
      name: "large.pdf",
      type: "application/pdf",
      size: MAX_IMPORT_PDF_BYTES + 1,
      slice: () => new Blob(["%PDF-1.7"]),
      arrayBuffer: async () => new TextEncoder().encode("%PDF-1.7").buffer,
    } as unknown as File
    expect((await validateImportFile(oversizedPdf)).error).toContain("50MB")

    const oversizedDocx = {
      name: "large.docx",
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      size: MAX_IMPORT_DOCX_BYTES + 1,
      arrayBuffer: async () => new Uint8Array([0x50, 0x4b, 0x03, 0x04]).buffer,
    } as unknown as File
    expect((await validateImportFile(oversizedDocx)).error).toContain("25MB")
  })

  it("honors cancellation before reading the file", async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(validateImportFile(new File(["%PDF-1.7"], "paper.pdf"), controller.signal)).rejects.toMatchObject({ name: "AbortError" })
  })
})
