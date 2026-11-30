import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import JSZip from "jszip"
import { JSDOM } from "jsdom"
import { afterEach, describe, expect, it } from "vitest"
import { makeDocument, requestFor, hasBytes, trackedRenderService, closeRenderServices } from "./render-test-harness"

afterEach(closeRenderServices)

describe("headless Node render service: media", () => {
  it("normalizes captured HEIC assets in the isolated image worker before native PDF compilation", async () => {
    const heic = await readFile(new URL("../import/fixtures/sample.heic", import.meta.url))
    const imageHash = createHash("sha256").update(heic).digest("hex")
    const document = makeDocument([
      { id: "heic-image", type: "img", url: "/assets/sample.heic", alt: "Imported HEIC", children: [{ text: "" }] },
    ])
    const service = trackedRenderService()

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

  it("renders Mermaid as vector SVG in a real PDF", async () => {
    const document = makeDocument([
      { id: "diagram-title", type: "h1", children: [{ text: "Diagram" }] },
      {
        id: "diagram-node",
        type: "mermaid",
        source: "flowchart LR\n  A[Add a block] --> B[Edit its content]\n  B --> C[Export the PDF]",
        children: [{ text: "" }],
      },
    ], "Headless Mermaid proof")
    const service = trackedRenderService()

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
    const service = trackedRenderService()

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
})
