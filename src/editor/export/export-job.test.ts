import { describe, expect, it } from "vitest"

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
    ["markdown", "md", "text/markdown"],
  ] as const)("creates a standalone %s download", async (format, extension, mimeType) => {
    const result = await createExportJob({
      format,
      title: "Quarterly Notes",
      markdownText: "markdown",
    })

    expect(result.filename).toBe(`Quarterly_Notes.${extension}`)
    expect(result.blob.type).toBe(mimeType)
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
