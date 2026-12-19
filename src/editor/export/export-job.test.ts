import { describe, expect, it, vi } from "vitest"

import { createExportJob } from "./export-job"

const value = [
  { id: "heading-1", type: "h1", children: [{ text: "Quarterly report" }] },
  { id: "paragraph-1", type: "p", children: [{ text: "One " }, { text: "bold café", bold: true }] },
]
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+nmQ8AAAAASUVORK5CYII="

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

  it("serializes the current document and title block as Markdown", async () => {
    const result = await createExportJob({ format: "markdown", title: "Report", value, publishing: { frontMatter: { title: "Front matter" } } })
    const markdown = await readBlob(result.blob)

    expect(markdown).toMatch(/^---\ntitle: Front matter\n---/)
    expect(markdown).toContain("# Quarterly report")
    expect(markdown).toContain("**bold café**")
  })

  it("exports UTF-8 plain text with variables resolved", async () => {
    const result = await createExportJob({
      format: "text",
      title: "Report",
      value: [...value, { id: "variable", type: "p", children: [{ text: "{{region}}" }] }],
      variables: [{ key: "region", value: "Québec" }],
    })

    expect(result.filename).toBe("Report.txt")
    expect(result.blob.type).toBe("text/plain;charset=utf-8")
    expect(await readBlob(result.blob)).toContain("One bold café\n\nQuébec")
  })

  it("wraps semantic HTML and embeds local images", async () => {
    const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0))
    const fetchImage = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      blob: async () => new Blob([bytes], { type: "image/png" }),
    } as Response)
    try {
      const result = await createExportJob({
        format: "html",
        title: "Report <2026>",
        value: [...value, { id: "picture", type: "img", url: "Report.assets/chart.png", children: [{ text: "" }] }],
      })
      expect(result.filename).toBe("Report__2026_.html")
      const html = await readBlob(result.blob)
      const parsed = new DOMParser().parseFromString(html, "text/html")
      expect(parsed.title).toBe("Report <2026>")
      expect(parsed.querySelector("h1")?.textContent).toBe("Quarterly report")
      expect(parsed.querySelector("strong")?.textContent).toBe("bold café")
      expect(parsed.querySelector("img")?.getAttribute("src")).toBe(`data:image/png;base64,${png}`)
      expect(fetchImage).toHaveBeenCalledTimes(1)
    } finally {
      fetchImage.mockRestore()
    }
  }, 15_000)

  it("produces an Office Open XML package for Word and Google Docs", async () => {
    const result = await createExportJob({
      format: "docx",
      title: "Report",
      value: [...value, { id: "picture", type: "img", url: `data:image/png;base64,${png}`, children: [{ text: "" }] }],
    })

    expect(result.filename).toBe("Report.docx")
    expect(result.blob.type).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document")
    const contents = await readBlob(result.blob)
    expect(contents.startsWith("PK")).toBe(true)
    expect(contents).toContain("word/document.xml")
    expect(contents).toContain("word/media/")
    expect(contents).toContain("Quarterly report")
  }, 15_000)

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
