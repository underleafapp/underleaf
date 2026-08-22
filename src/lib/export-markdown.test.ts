import { beforeEach, describe, it, expect, vi } from "vitest"
import type { Block } from "@/types/block"
import { exportToMarkdownBlob, exportToHtmlBlob } from "./export-markdown"

const { mockRenderBlockPngDataUrl } = vi.hoisted(() => ({
  mockRenderBlockPngDataUrl: vi.fn(),
}))

vi.mock("./export-block", () => ({
  renderBlockPngDataUrl: mockRenderBlockPngDataUrl,
}))

function block(type: Block["type"], data: Record<string, unknown> = {}): Block {
  return { id: `b-${type}`, type, data: data as any }
}

function blobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsText(blob)
  })
}

async function md(title: string, blocks: Block[], pdfOptions?: { coverPage?: { enabled: boolean; title?: string; author?: string; date?: string; subject?: string; college?: string; registrationNumber?: string } }): Promise<string> {
  return blobText(await exportToMarkdownBlob(title, blocks, { pdfOptions: pdfOptions as any }))
}

beforeEach(() => {
  vi.clearAllMocks()
  mockRenderBlockPngDataUrl.mockImplementation(async (b: Block) => `data:image/png;base64,${b.id}`)
})

describe("exportToMarkdownBlob", () => {
  it("prefixes the document title when there is no cover", async () => {
    const out = await md("My Doc", [block("section", { heading: "Intro", content: "Body" })])
    expect(out).toContain("# My Doc")
    expect(out).toContain("## Intro")
    expect(out).toContain("Body")
  })

  it("does not duplicate the title when a cover page is enabled", async () => {
    const out = await md("My Doc", [block("section", { heading: "Intro", content: "Body" })], {
      coverPage: { enabled: true, title: "Cover Title", author: "Ada", date: "2026" },
    })
    expect(out).toContain("# Cover Title")
    expect(out).not.toContain("# My Doc")
    expect(out).toContain("Ada · 2026")
    expect(out).toContain("## Intro")
  })

  it("keeps the document title when the cover page is disabled but present", async () => {
    const out = await md("My Doc", [block("section", { heading: "Intro", content: "Body" })], {
      coverPage: { enabled: false, title: "Cover Title" },
    })
    expect(out).toContain("# My Doc")
    expect(out).not.toContain("# Cover Title")
  })

  it("exports code as a fenced block with language", async () => {
    const out = await md("T", [block("code", { language: "python", code: "print(1)" })])
    expect(out).toContain("```python")
    expect(out).toContain("print(1)")
    expect(out).toContain("```")
  })

  it("exports tables as GFM pipes with escaped cells", async () => {
    const out = await md("T", [block("table", { caption: "Data", headers: ["A", "B|C"], rows: [["1", "2"]], showHeader: true })])
    expect(out).toContain("| A | B\\|C |")
    expect(out).toContain("| --- | --- |")
    expect(out).toContain("| 1 | 2 |")
  })

  it("exports block math as display math", async () => {
    const out = await md("T", [block("math", { equation: "E = mc^2", isBlock: true, caption: "" })])
    expect(out).toContain("$$\nE = mc^2\n$$")
  })

  it("exports lists with ordered numbering start", async () => {
    const out = await md("T", [block("list", { ordered: true, items: ["a", "b"], start: 3 })])
    expect(out).toContain("3. a")
    expect(out).toContain("4. b")
  })

  it("exports callouts as blockquotes", async () => {
    const out = await md("T", [block("callout", { content: "Mind the gap\nLine two", variant: "warning" })])
    expect(out).toContain("> Mind the gap")
    expect(out).toContain("> Line two")
  })

  it("exports mermaid as a fenced source block", async () => {
    const out = await md("T", [block("mermaid", { source: "flowchart LR\n  A --> B", theme: "default" })])
    expect(out).toContain("```mermaid")
    expect(out).toContain("flowchart LR")
    expect(mockRenderBlockPngDataUrl).not.toHaveBeenCalled()
  })

  it("embeds rasterized media blocks as data URLs", async () => {
    const out = await md("T", [
      block("image", { caption: "Photo", width: "100%" }),
      block("barchart", { title: "Chart", labels: ["A"], datasets: [{ label: "s", data: [1] }], caption: "" }),
    ])
    expect(out).toContain("![Photo](data:image/png;base64,b-image)")
    expect(out).toContain("![Chart](data:image/png;base64,b-barchart)")
    expect(mockRenderBlockPngDataUrl).toHaveBeenCalledTimes(2)
  })

  it("skips disabled blocks", async () => {
    const out = await md("T", [
      { ...block("section", { heading: "On", content: "x" }), disabled: true },
      block("section", { heading: "Kept", content: "y" }),
    ])
    expect(out).not.toContain("On")
    expect(out).toContain("Kept")
  })

  it("exports resume blocks from their fields", async () => {
    const out = await md("T", [block("experience", { role: "Engineer", company: "ACME", startDate: "2020", endDate: "2022", description: "Built things", bullets: ["Ship fast"], technologies: ["TS"] })])
    expect(out).toContain("### Engineer @ ACME")
    expect(out).toContain("*2020 – 2022*")
    expect(out).toContain("- Ship fast")
    expect(out).toContain("**Technologies:** TS")
  })
})

describe("exportToHtmlBlob", () => {
  it("wraps markdown in a document shell", async () => {
    const html = await blobText(await exportToHtmlBlob("My Doc", [block("section", { heading: "Intro", content: "Hello" })]))
    expect(html).toContain("<!doctype html>")
    expect(html).toContain("<title>My Doc</title>")
    expect(html).toContain("<h2>Intro</h2>")
    expect(html).toContain("<p>Hello</p>")
  })

  it("turns mermaid fences into mermaid divs", async () => {
    const html = await blobText(await exportToHtmlBlob("T", [block("mermaid", { source: "flowchart LR\n  A --> B", theme: "default" })]))
    expect(html).toContain('<div class="mermaid">')
    expect(html).toContain("flowchart LR")
    expect(html).not.toContain("language-mermaid")
  })

  it("escapes the title in the document head", async () => {
    const html = await blobText(await exportToHtmlBlob("A <B> & \"C\"", []))
    expect(html).toContain("<title>A &lt;B&gt; &amp; &quot;C&quot;</title>")
  })
})
