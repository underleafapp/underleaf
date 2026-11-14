import { createHash } from "node:crypto"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { performance } from "node:perf_hooks"
import { createCanvas, loadImage } from "@napi-rs/canvas"
import JSZip from "jszip"
import { JSDOM } from "jsdom"
import { afterEach, describe, expect, it } from "vitest"
import { documentRevision } from "@underleaf/document-core/digest"
import { UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "@underleaf/document-core/schema"
import type { RenderRequest } from "@underleaf/application-core/render"
import { validateRenderOptions } from "./options"
import { createNodeRenderService } from "./service"
import { runImportWorker } from "../import/worker-client"

const TINY_PNG = Uint8Array.from(Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
))
const FONT_DIRECTORY = resolve(import.meta.dirname, "../../../../public/fonts")
const services: Array<Awaited<ReturnType<typeof createNodeRenderService>>> = []

function makeDocument(content: UnderleafDocument["content"], title = "Headless export proof"): UnderleafDocument {
  return UNDERLEAF_DOCUMENT_SCHEMA.parse({
    version: 2,
    schemaRevision: 2,
    id: "headless-render-proof",
    title,
    content,
    variables: [],
    publishing: { paperSize: "A4", margin: "normal", fontFamily: "source-serif-4" },
    createdAt: "2026-10-11T04:00:00.000Z",
    updatedAt: "2026-10-11T04:00:00.000Z",
  })
}

async function requestFor(document: UnderleafDocument, format: RenderRequest["format"], assets: RenderRequest["capture"]["assets"] = []): Promise<RenderRequest> {
  return {
    target: { kind: "local", path: "/tmp/headless-render-proof.underleaf.json" },
    capture: { document, revision: await documentRevision(document), assets },
    format,
    ...(format === "pdf" || format === "png" ? { options: { creationTimestamp: Math.floor(Date.UTC(2026, 9, 11) / 1000) } } : {}),
    ...(format === "png" ? { pages: [1], ppi: 72 } : {}),
  }
}

function hasBytes(bytes: Uint8Array, signature: readonly number[]): boolean {
  return signature.every((byte, index) => bytes[index] === byte)
}

afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.close()))
})

describe("headless Node render service", () => {
  it("fits a tall SVG inside the printable page without clipping its top or bottom", async () => {
    const bytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="1000" viewBox="0 0 100 1000"><rect width="100" height="1000" fill="white"/><rect width="100" height="100" fill="red"/><rect y="900" width="100" height="100" fill="blue"/></svg>')
    const document = makeDocument([{ id: "tall-image", type: "img", url: "underleaf-asset://tall-svg", children: [{ text: "" }] }])
    const service = createNodeRenderService({ fontDirectory: FONT_DIRECTORY })
    services.push(service)
    const result = await service.render(await requestFor(document, "png", [{ nodeId: "tall-image", assetId: "tall-svg", mimeType: "image/svg+xml", bytes, sha256: createHash("sha256").update(bytes).digest("hex") }]))
    expect(result.pageCount).toBe(1)
    const image = await loadImage(Buffer.from(result.artifact.bytes))
    const canvas = createCanvas(image.width, image.height)
    const context = canvas.getContext("2d")
    context.drawImage(image, 0, 0)
    const pixels = context.getImageData(0, 0, image.width, image.height).data
    let red = 0
    let blue = 0
    for (let offset = 0; offset < pixels.length; offset += 4) {
      if (pixels[offset] > 240 && pixels[offset + 1] < 15 && pixels[offset + 2] < 15) red++
      if (pixels[offset] < 15 && pixels[offset + 1] < 15 && pixels[offset + 2] > 240) blue++
    }
    canvas.width = canvas.height = 0
    expect(red).toBeGreaterThan(100)
    expect(blue).toBeGreaterThan(100)
  }, 60_000)

  it("reports layout overflow as block-scoped diagnostics instead of requiring visual inspection", async () => {
    const equation = (id: string, tex: string) => ({ id, type: "equation", texExpression: tex, children: [{ text: "" }] })
    const service = createNodeRenderService({ fontDirectory: FONT_DIRECTORY })
    services.push(service)

    const clean = await service.render(await requestFor(makeDocument([equation("short", "E = mc^2")]), "pdf"))
    expect(clean.diagnostics.filter(({ code }) => code.startsWith("layout-overflow"))).toEqual([])

    // Display math wider than the text column is LaTeX's overfull hbox.
    const wide = equation("wide", Array.from({ length: 60 }, (_, index) => `x_{${index}}`).join(" + "))
    const result = await service.render(await requestFor(makeDocument([wide]), "pdf"))
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "layout-overflow-equation", severity: "warning", path: ["wide"], message: expect.stringContaining("equation") }),
    ]))
  }, 60_000)

  it("strictly validates render options before render work is queued", () => {
    expect(() => validateRenderOptions("docx", { orientation: "sideways" })).toThrow(/Invalid docx render option/)
    expect(() => validateRenderOptions("docx", { unexpected: true })).toThrow(/Invalid docx render option/)
    expect(() => validateRenderOptions("pdf", { creationTimestamp: 253_402_300_800 })).toThrow(/Invalid pdf render option/)
    expect(() => validateRenderOptions("markdown", { creationTimestamp: 1 })).toThrow(/Invalid markdown render option/)
    expect(() => validateRenderOptions("docx", { orientation: "landscape", margin: "wide" })).not.toThrow()
  })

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
    const service = createNodeRenderService({ fontDirectory: FONT_DIRECTORY })
    services.push(service)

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

  it("normalizes captured HEIC assets in the isolated image worker before native PDF compilation", async () => {
    const heic = await readFile(new URL("../import/fixtures/sample.heic", import.meta.url))
    const imageHash = createHash("sha256").update(heic).digest("hex")
    const document = makeDocument([
      { id: "heic-image", type: "img", url: "/assets/sample.heic", alt: "Imported HEIC", children: [{ text: "" }] },
    ])
    const service = createNodeRenderService({ fontDirectory: FONT_DIRECTORY })
    services.push(service)

    const result = await service.render(await requestFor(document, "pdf", [{
      nodeId: "heic-image",
      assetId: `heic-image:${imageHash}`,
      mimeType: "image/heic",
      sha256: imageHash,
      bytes: heic,
    }]))

    expect(hasBytes(result.artifact.bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])).toBe(true)
    expect(result.pageCount).toBe(1)
    expect(result.provenance.assets).toEqual([{ nodeId: "heic-image", assetId: `heic-image:${imageHash}`, sha256: imageHash }])
    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([])
  }, 180_000)

  it("renders Mermaid in isolated Chromium before compiling a real PDF", async () => {
    const document = makeDocument([
      { id: "diagram-title", type: "h1", children: [{ text: "Diagram" }] },
      {
        id: "diagram-node",
        type: "mermaid",
        source: "flowchart LR\n  A[Add a block] --> B[Edit its content]\n  B --> C[Export the PDF]",
        children: [{ text: "" }],
      },
    ], "Headless Mermaid proof")
    const service = createNodeRenderService({ fontDirectory: FONT_DIRECTORY })
    services.push(service)

    const pdf = await service.render(await requestFor(document, "pdf"))
    expect(hasBytes(pdf.artifact.bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])).toBe(true)
    expect(pdf.pageCount).toBe(1)
  }, 120_000)

  it("renders the remaining native static families in HTML and preserves DOCX fallbacks with diagnostics", async () => {
    const document = makeDocument([
      { id: "static-title", type: "h1", children: [{ text: "Static family title" }] },
      { id: "static-toc", type: "toc", children: [{ text: "" }] },
      { id: "static-toggle", type: "toggle", title: "More details", children: [{ type: "p", children: [{ text: "Toggle body" }] }] },
      { id: "static-date", type: "date", date: "2026-10-11", rawDate: "October 11, 2026", children: [{ text: "" }] },
      { id: "static-video", type: "video", url: "https://media.example.test/demo.mp4", caption: "Demo video", children: [{ text: "" }] },
      { id: "static-audio", type: "audio", url: "https://media.example.test/demo.mp3", caption: "Demo audio", children: [{ text: "" }] },
      { id: "static-file", type: "file", url: "https://media.example.test/guide.pdf", name: "Guide PDF", children: [{ text: "" }] },
      { id: "static-embed", type: "media_embed", url: "https://media.example.test/embed/1", caption: "Embedded media", children: [{ text: "" }] },
      { id: "static-placeholder", type: "placeholder", name: "Chart placeholder", children: [{ text: "" }] },
      { id: "static-column-group", type: "column_group", children: [
        { id: "static-column-one", type: "column", width: "50%", children: [{ type: "p", children: [{ text: "Left column" }] }] },
        { id: "static-column-two", type: "column", width: "50%", children: [{ type: "p", children: [{ text: "Right column" }] }] },
      ] },
      { id: "static-page-break", type: "pagebreak", children: [{ text: "" }] },
    ])
    const service = createNodeRenderService({ fontDirectory: FONT_DIRECTORY })
    services.push(service)

    const html = await service.render(await requestFor(document, "html"))
    const htmlSource = new TextDecoder().decode(html.artifact.bytes)
    const parsedHtml = new JSDOM(htmlSource).window.document
    expect(htmlSource).toContain("More details")
    expect(htmlSource).toContain("Toggle body")
    expect(htmlSource).toContain("2026-10-11")
    expect(htmlSource).toContain("<video")
    expect(htmlSource).toContain("<audio")
    expect(htmlSource).toContain("Guide PDF")
    expect(htmlSource).toContain("Open embedded media")
    expect(htmlSource).toContain("Chart placeholder")
    expect(htmlSource).toContain("Left column")
    expect(htmlSource).toContain("Right column")
    expect(parsedHtml.querySelector(".slate-pagebreak")?.getAttribute("style")?.replaceAll(" ", "")).toContain("break-after:page")
    expect(html.diagnostics).toEqual([])

    const docx = await service.render(await requestFor(document, "docx"))
    const archive = await JSZip.loadAsync(docx.artifact.bytes)
    const wordXml = await archive.file("word/document.xml")?.async("string")
    expect(wordXml).toContain("More details")
    expect(wordXml).toContain("Toggle body")
    expect(wordXml).toContain("Guide PDF")
    expect(wordXml).toContain("https://media.example.test/demo.mp4")
    expect(wordXml).toContain("https://media.example.test/demo.mp3")
    expect(wordXml).toContain("Embedded media")
    expect(wordXml).toContain("Left column")
    expect(wordXml).toContain("Right column")
    expect(wordXml).toContain("w:type=\"page\"")
    const mediaDiagnostics = docx.diagnostics.filter(({ code }) => code === "docx-media-as-link")
    expect(mediaDiagnostics).toHaveLength(1)
    expect(mediaDiagnostics[0]?.message).toContain("3 items")
  }, 120_000)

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
    const service = createNodeRenderService({ fontDirectory: FONT_DIRECTORY })
    services.push(service)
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
