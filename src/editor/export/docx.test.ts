import { describe, expect, it, vi } from "vitest"

// @platejs/math ships an ESM chunk whose top-level katex CSS import cannot be
// loaded natively by Node under Vitest (see the editor-route smoke tests).
vi.mock("@platejs/math", async () => {
  const { createSlatePlugin } = await import("platejs")
  const stub = (key: string) => createSlatePlugin({ key })
  return {
    BaseEquationPlugin: stub("equation"),
    BaseInlineEquationPlugin: stub("inline_equation"),
    MathRules: { markdown: () => [] },
    insertEquation: vi.fn(),
    insertInlineEquation: vi.fn(),
    getEquationHtml: () => "",
  }
})

import JSZip from "jszip"
import { docxToPlateValue, plateToDocxBlob } from "./docx"

// The app bundle resolves mammoth's browser build, whose openZip accepts
// `{ arrayBuffer }`. The Node build used under Vitest only accepts
// path/buffer/file, so adapt the call while keeping the conversion real.
vi.mock("mammoth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("mammoth")>()
  const convertToHtml = (input: Record<string, unknown>, options?: unknown) => {
    if (input.arrayBuffer && !input.buffer && !input.path && !input.file) {
      return actual.convertToHtml(
        { buffer: Buffer.from(input.arrayBuffer as ArrayBuffer) } as never,
        options as never,
      )
    }
    return actual.convertToHtml(input as never, options as never)
  }
  const actualWithDefault = actual as typeof actual & { default?: typeof actual }
  const defaultExport = { ...(actualWithDefault.default ?? actual), convertToHtml }
  return {
    ...actual,
    convertToHtml,
    default: defaultExport,
  } as unknown as typeof actual
})

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

// jsdom Blobs do not interop with Response/stream APIs; FileReader does.
function blobToArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(blob)
  })
}

describe("plateToDocxBlob", () => {
  it("produces a DOCX zip containing the document body", async () => {
    const blob = await plateToDocxBlob(
      [
        { id: "d1", type: "h1", children: [{ text: "Quarterly report" }] },
        { id: "d2", type: "p", children: [{ text: "Body text with substance." }] },
      ],
      { title: "Quarterly report" },
    )

    expect(blob.type).toBe(DOCX_MIME)
    expect(blob.size).toBeGreaterThan(0)

    const zip = await JSZip.loadAsync(await blobToArrayBuffer(blob))
    expect(zip.file("[Content_Types].xml")).toBeTruthy()
    const documentXml = await zip.file("word/document.xml")!.async("string")
    expect(documentXml).toContain("Quarterly report")
    expect(documentXml).toContain("Body text with substance.")
  })

  it("round trips through docxToPlateValue", async () => {
    const blob = await plateToDocxBlob(
      [
        { id: "r1", type: "h1", children: [{ text: "Imported heading" }] },
        { id: "r2", type: "p", children: [{ text: "Imported paragraph" }] },
      ],
      { title: "Round trip" },
    )

    const value = await docxToPlateValue(await blobToArrayBuffer(blob))
    const serialized = JSON.stringify(value)
    expect(serialized).toContain("Imported heading")
    expect(serialized).toContain("Imported paragraph")
    expect(value.every((node: any) => typeof node.id === "string" && node.id.length > 0)).toBe(true)
  })

  it("uses Word-compatible inline code styling instead of preview-only classes", async () => {
    const blob = await plateToDocxBlob([
      {
        id: "code-block",
        type: "code_block",
        lang: "ts",
        children: [{ type: "code_line", children: [{ text: "const answer = 42" }] }],
      },
    ] as any)

    const zip = await JSZip.loadAsync(await blobToArrayBuffer(blob))
    const documentXml = await zip.file("word/document.xml")!.async("string")

    expect(documentXml).toContain("Courier New")
    expect(documentXml).toContain("const answer = 42")
  })

  it("retains an embedded media URL as a DOCX-readable fallback link", async () => {
    const blob = await plateToDocxBlob([
      {
        id: "embed",
        type: "media_embed",
        url: "https://www.youtube.com/embed/example",
        caption: [{ text: "Demo video" }],
        children: [{ text: "" }],
      },
    ] as any)

    const zip = await JSZip.loadAsync(await blobToArrayBuffer(blob))
    const documentXml = await zip.file("word/document.xml")!.async("string")
    expect(documentXml).toContain("https://www.youtube.com/embed/example")
    expect(documentXml).toContain("Demo video")
  })
})
