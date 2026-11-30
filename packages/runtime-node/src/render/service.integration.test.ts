import { createHash } from "node:crypto"
import JSZip from "jszip"
import { JSDOM } from "jsdom"
import { afterEach, describe, expect, it } from "vitest"
import { validateRenderOptions } from "./options"
import { runImportWorker } from "../import/worker-client"
import { TINY_PNG, makeDocument, requestFor, hasBytes, trackedRenderService, closeRenderServices } from "./render-test-harness"

afterEach(closeRenderServices)

describe("headless Node render service: formats", () => {
  it("exports a real V2 document through every format with tables, media, math, code, lists, callouts, and footnotes", async () => {
    const imageHash = createHash("sha256").update(TINY_PNG).digest("hex")
    const image = {
      nodeId: "render-image",
      assetId: "image-asset",
      mimeType: "image/png",
      sha256: imageHash,
      bytes: TINY_PNG,
      width: 1,
      height: 1,
    }
    const document = makeDocument([
      { id: "render-heading", type: "h1", children: [{ text: "Real compiler proof" }] },
      { id: "render-paragraph", type: "p", children: [{ text: "A rich " }, { text: "native document", bold: true }, { id: "render-inline-equation", type: "inline_equation", texExpression: "a^2+b^2=c^2", children: [{ text: "" }] }] },
      { id: "render-equation", type: "equation", texExpression: "x^2 + y^2 = z^2", caption: "Equation caption", children: [{ text: "" }] },
      { id: "render-divider", type: "hr", variant: "dashed", children: [{ text: "" }] },
      { id: "render-code", type: "code_block", lang: "typescript", children: [{ id: "render-code-line", type: "code_line", children: [{ text: "const answer = 42" }] }] },
      { id: "render-list-one", type: "p", listStyleType: "disc", children: [{ text: "First semantic list item" }] },
      { id: "render-list-two", type: "p", listStyleType: "disc", children: [{ text: "Second semantic list item" }] },
      { id: "render-callout", type: "callout", variant: "tip", icon: "lightbulb", children: [{ type: "p", children: [{ text: "Callout content is preserved" }] }] },
      { id: "render-footnote-paragraph", type: "p", children: [{ text: "Footnote reference" }, { id: "render-footnote-reference", type: "footnoteReference", identifier: "1", children: [{ text: "" }] }] },
      { id: "render-footnote-definition", type: "footnoteDefinition", identifier: "1", children: [{ type: "p", children: [{ text: "Footnote definition content" }] }] },
      { id: "render-table", type: "table", children: [{
        id: "render-row",
        type: "tr",
        children: [
          { id: "render-head", type: "th", children: [{ type: "p", children: [{ text: "Column" }] }] },
          { id: "render-cell", type: "td", children: [{ type: "p", children: [{ text: "Value" }] }] },
        ],
      }] },
      { id: "render-image", type: "img", url: "/assets/tiny.png", alt: "One pixel", children: [{ text: "" }] },
      { id: "render-drawing", type: "drawing", strokes: [{
        id: 1, pen: "pen", color: "#2b6cb0", size: 4, opacity: 1, points: [[25, 25, 1], [80, 60, 1]],
      }], caption: "Drawing caption", children: [{ text: "" }] },
      { id: "render-mermaid", type: "mermaid", source: "flowchart LR\n  A[Source] --> B[Export]", caption: "Diagram caption", children: [{ text: "" }] },
      { id: "render-chart", type: "barchart", title: "Revenue by quarter", labels: ["Q1", "Q2"], datasets: [{ label: "Net", data: [4, -2], color: "#123456" }], caption: "Chart caption", showValues: true, children: [{ text: "" }] },
    ])
    const service = trackedRenderService()

    const markdown = await service.render(await requestFor(document, "markdown", [image]))
    expect(markdown.artifact.mimeType).toBe("text/markdown;charset=utf-8")
    expect(new TextDecoder().decode(markdown.artifact.bytes)).toContain("Real compiler proof")

    const html = await service.render(await requestFor(document, "html", [image]))
    const htmlSource = new TextDecoder().decode(html.artifact.bytes)
    expect(htmlSource).toContain("<table")
    expect(htmlSource).toContain("Real compiler proof")
    expect(htmlSource).toContain("<math")
    expect(htmlSource).toContain("<pre")
    expect(htmlSource).toContain("<ul")
    expect(htmlSource).toContain("<aside")
    expect(htmlSource).toContain("Callout content is preserved")
    expect(htmlSource).toContain("footnote-1")
    expect(htmlSource).toContain("Footnote definition content")
    expect(htmlSource).toContain('data-block-id="render-inline-equation"')
    expect(htmlSource).toContain("<hr")
    expect(htmlSource).toContain("dashed")
    expect(htmlSource).toContain("Diagram caption")
    expect(htmlSource).toContain("Drawing caption")
    expect(htmlSource).toContain("Chart caption")
    expect(htmlSource).toContain("data:image/svg+xml;base64,")
    expect(htmlSource.match(/<img\b/g)?.length).toBeGreaterThanOrEqual(4)
    expect(htmlSource).toContain("First semantic list item")
    const parsedHtml = new JSDOM(htmlSource).window.document
    expect(parsedHtml.querySelector("pre")?.textContent).toContain("const answer = 42")

    const docx = await service.render(await requestFor(document, "docx", [image]))
    const archive = await JSZip.loadAsync(docx.artifact.bytes)
    const wordXml = await archive.file("word/document.xml")?.async("string")
    expect(wordXml).toContain("Real compiler proof")
    expect(wordXml).toContain("<w:tbl")
    expect(wordXml).toContain("x^2 + y^2 = z^2")
    expect(wordXml).toContain("a^2+b^2=c^2")
    expect(wordXml).toContain("Callout content is preserved")
    expect(wordXml).toContain("Footnote definition content")
    expect(wordXml).toContain("Courier New")
    expect(wordXml).toContain("First semantic list item")
    expect(wordXml).toContain("const answer = 42")
    expect(wordXml).toContain("Diagram caption")
    expect(wordXml).toContain("Drawing caption")
    expect(wordXml).toContain("Chart caption")
    expect(Object.keys(archive.files).filter((fileName) => fileName.startsWith("word/media/")).length).toBeGreaterThanOrEqual(4)
    expect(docx.diagnostics.map(({ code }) => code)).toEqual(expect.arrayContaining([
      "docx-equation-as-text",
      "docx-drawing-rasterized",
      "docx-diagram-rasterized",
    ]))
    const importedDocx = await runImportWorker("docx-worker", {
      fileName: "roundtrip.docx",
      bytes: docx.artifact.bytes,
    }, undefined, 90_000)
    // The DOCX worker returns Plate content (through the shared HTML codec), not flat items.
    const importedNodes = (importedDocx.content ?? []) as Array<{ type?: string; children?: unknown }>
    const importedTypes = importedNodes.map((node) => node.type)
    expect(importedNodes.some((node) => /^h[1-6]$/.test(node.type ?? "") && JSON.stringify(node.children).includes("Real compiler proof"))).toBe(true)
    expect(importedTypes).toContain("table")
    expect(importedTypes.some((type) => type === "img" || type === "image")).toBe(true)

    const pdf = await service.render(await requestFor(document, "pdf", [image]))
    expect(hasBytes(pdf.artifact.bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])).toBe(true)
    expect(pdf.artifact.sha256).toBe(createHash("sha256").update(pdf.artifact.bytes).digest("hex"))
    expect(pdf.artifact.sha256).toMatch(/^[a-f0-9]{64}$/)
    expect(pdf.pageCount).toBeGreaterThan(0)
    expect(pdf.provenance.rendererVersion).toContain("underleaf-print/v1")
    expect(pdf.provenance.fontCatalogVersion).toMatch(/^sha256:[a-f0-9]{64}$/)

    const png = await service.render(await requestFor(document, "png", [image]))
    expect(png.artifact.mimeType).toBe("image/png")
    expect(hasBytes(png.artifact.bytes, [0x89, 0x50, 0x4e, 0x47])).toBe(true)
    expect(png.pageCount).toBe(pdf.pageCount)
  }, 240_000)

  it("exports LaTeX source as one zip with the .tex, the .bib and every figure", async () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="red"/></svg>')
    const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex")
    const document = makeDocument([
      { id: "h", type: "h1", children: [{ text: "Results & more" }] },
      { id: "p", type: "p", children: [{ text: "See " }, { id: "r", type: "ref", target: "photo", children: [{ text: "" }] }, { text: " and " }, { id: "c", type: "cite", keys: ["k1"], children: [{ text: "" }] }, { text: "." }] },
      { id: "photo", type: "img", url: "underleaf-asset://photo", caption: [{ text: "A photo" }], children: [{ text: "" }] },
      { id: "logo", type: "img", url: "underleaf-asset://logo", children: [{ text: "" }] },
      { id: "chart", type: "barchart", labels: ["a", "b"], datasets: [{ label: "n", data: [1, 2] }], caption: "Counts", children: [{ text: "" }] },
      { id: "bib", type: "bibliography", entries: [{ key: "k1", type: "book", title: "A Book", authors: ["Doe, Jane"], year: 2020 }], children: [{ text: "" }] },
    ])
    const service = trackedRenderService()
    const result = await service.render(await requestFor(document, "latex", [
      { nodeId: "photo", assetId: "photo", mimeType: "image/png", bytes: TINY_PNG, sha256: sha(TINY_PNG) },
      { nodeId: "logo", assetId: "logo", mimeType: "image/svg+xml", bytes: svg, sha256: sha(svg) },
    ]))
    expect(result.artifact.fileName).toBe("Headless export proof-latex.zip")
    const archive = await JSZip.loadAsync(result.artifact.bytes)
    expect(Object.keys(archive.files).sort()).toEqual(["figures/chart.png", "figures/logo.png", "figures/photo.png", "main.tex", "references.bib"])
    const tex = await archive.file("main.tex")!.async("string")
    expect(tex).toContain("\\section*{Results \\& more}")
    expect(tex).toContain("Figure~\\ref{fig:photo}")
    expect(tex).toContain("\\includegraphics[width=\\linewidth,keepaspectratio]{figures/logo.png}")
    expect(tex).toContain("\\caption{Counts}")
    expect(await archive.file("references.bib")!.async("string")).toContain("@book{k1,")
    expect(result.diagnostics.filter(({ severity }) => severity !== "info")).toEqual([])
    expect(validateRenderOptions("latex")).toBeUndefined()
    expect(() => validateRenderOptions("latex", { x: 1 })).toThrow(/Invalid latex render option/)
  }, 60_000)
})
