import { describe, expect, it, vi } from "vitest"

vi.mock("./html-fonts", () => ({ htmlFontCss: vi.fn(async () => "@font-face{font-family:Test}") }))

vi.mock("./docx", () => ({
  plateToDocxBlob: vi.fn(async () => new Blob(["docx"], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })),
}))

import { createExportJob } from "./export-job"

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => resolve(String(reader.result))
    reader.readAsText(blob)
  })
}

describe("createExportJob", () => {
  it.each([
    ["typst", "typ", "text/plain;charset=utf-8"],
    ["markdown", "md", "text/markdown"],
    ["html", "html", "text/html;charset=utf-8"],
  ] as const)("creates a standalone %s download", async (format, extension, mimeType) => {
    const result = await createExportJob({
      format,
      title: "Quarterly Notes",
      typstText: "typst",
      markdownText: "markdown",
      htmlText: "<p>html</p>",
    })

    expect(result.filename).toBe(`Quarterly_Notes.${extension}`)
    expect(result.blob.type).toBe(mimeType)
  })

  it("requires prepared PDF bytes", async () => {
    await expect(createExportJob({ format: "pdf", title: "Draft" }))
      .rejects.toThrow("PDF preview is not ready")
    await expect(createExportJob({ format: "pdf", title: "Draft", pdfBytes: new Uint8Array() }))
      .rejects.toThrow("PDF preview is not ready")
  })

  it.each(["typst", "markdown", "html"] as const)("rejects missing %s content", async (format) => {
    await expect(createExportJob({ format, title: "Draft" })).rejects.toThrow("source is not ready")
  })

  it("uses a safe download filename for document titles", async () => {
    const result = await createExportJob({ format: "markdown", title: "../Secrets\\: Report?", markdownText: "notes" })
    expect(result.filename).toBe("_Secrets___Report_.md")
  })

  it("serializes a canonical V2 Underleaf document without React", async () => {
    const result = await createExportJob({
      format: "underleaf",
      id: "draft-1",
      title: "Draft",
      value: [{ id: "paragraph-1", type: "p", children: [{ text: "Hello" }] }],
      createdAt: "2026-01-01T00:00:00.000Z",
    })
    const document = JSON.parse(await readBlob(result.blob))

    expect(result.filename).toBe("Draft.underleaf")
    expect(document).toMatchObject({ version: 2, schemaRevision: 2, id: "draft-1", title: "Draft" })
    expect(document.content).toHaveLength(1)
  })
})
