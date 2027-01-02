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

    expect(result.filename).toBe(`Quarterly Notes.${extension}`)
    expect(result.blob.type).toBe(mimeType)
  })

  it("uses a safe download filename for document titles", async () => {
    const result = await createExportJob({ format: "markdown", title: "../Secrets\\: Report?", markdownText: "notes" })
    expect(result.filename).toBe("_Secrets__ Report_.md")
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
      arrayBuffer: async () => bytes.buffer,
    } as Response)
    try {
      const result = await createExportJob({
        format: "html",
        title: "Report <2026>",
        value: [...value, { id: "picture", type: "img", url: "Report.assets/chart.png", children: [{ text: "" }] }],
      })
      expect(result.filename).toBe("Report _2026_.html")
      const html = await readBlob(result.blob)
      const parsed = new DOMParser().parseFromString(html, "text/html")
      expect(parsed.title).toBe("Report <2026>")
      expect(parsed.querySelector("h1")?.textContent).toBe("Quarterly report")
      expect(parsed.querySelector("strong")?.textContent).toBe("bold café")
      expect(parsed.querySelector("img")?.getAttribute("src")).toBe(`data:image/png;base64,${png}`)
      // Non-font bytes returned for /fonts/* must never be embedded as @font-face.
      expect(html).not.toContain("data:font/")
      const imageCalls = fetchImage.mock.calls.filter(([url]) => String(url).includes("Report.assets/chart.png"))
      expect(imageCalls).toHaveLength(1)
    } finally {
      fetchImage.mockRestore()
    }
  }, 15_000)

  it("embeds only the document's valid font files, theme tokens, cover, and metadata in HTML", async () => {
    const otfBytes = new Uint8Array([0x4f, 0x54, 0x54, 0x4f, 0x00, 0x01]) // "OTTO" magic header
    const fetchAsset = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      const target = String(url)
      if (target.startsWith("/fonts/")) {
        return { ok: true, arrayBuffer: async () => otfBytes.buffer.slice(0) } as Response
      }
      throw new Error(`Unexpected fetch: ${target}`)
    })
    try {
      const result = await createExportJob({
        format: "html",
        title: "Annual Review",
        value: [
          { id: "h", type: "h1", children: [{ text: "Overview" }] },
          { id: "eq", type: "equation", texExpression: "E=mc^2", children: [{ text: "" }] },
        ],
        publishing: {
          theme: "report",
          style: { surface: "charcoal", accent: "#38bdf8" },
          columns: 2,
          coverPage: { enabled: true, title: "Annual Review", author: "Ada Lovelace", subject: "Summary" },
          frontMatter: { abstract: "Executive summary text." },
          watermark: "DRAFT",
        },
      })
      const html = await readBlob(result.blob)
      const parsed = new DOMParser().parseFromString(html, "text/html")
      expect(parsed.documentElement.getAttribute("data-theme")).toBe("dark")
      expect(parsed.querySelector('meta[name="color-scheme"]')?.getAttribute("content")).toBe("dark")
      expect(parsed.querySelector('meta[name="author"]')?.getAttribute("content")).toBe("Ada Lovelace")
      expect(parsed.querySelector('meta[name="description"]')?.getAttribute("content")).toBe("Executive summary text.")
      expect(html).toContain("font-src data:")
      expect(html).toContain("data:font/otf;base64,")
      expect(html).toContain("Latin Modern Math")
      expect(html).toContain("ul-watermark")
      // Cover page stays outside .ul-body so two-column flow never wraps it.
      const cover = parsed.querySelector(".ul-cover")
      expect(cover).not.toBeNull()
      expect(cover?.closest(".ul-body")).toBeNull()
      const fetchedPaths = fetchAsset.mock.calls.map(([url]) => String(url))
      expect(fetchedPaths.some((p) => p.includes("latinmodern-math.otf"))).toBe(true)
      // No code/terminal/kbd nodes in the document, so no mono font is embedded.
      expect(fetchedPaths.some((p) => p.includes("mono"))).toBe(false)
    } finally {
      fetchAsset.mockRestore()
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
