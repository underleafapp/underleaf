import path from "node:path"
import { NodeCompiler } from "@myriaddreamin/typst-ts-node-compiler"
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs"
import type { Value } from "platejs"
import { LAYOUT_PROBE_SELECTOR, layoutProbeDiagnostics } from "./layout-probes"
import { plateToTypst } from "./serialize-document"
import type { TypstDiagnostic, TypstSerializeOptions } from "./types"

/**
 * Shared harness for contract tests that compile real PDFs with the Node
 * Typst compiler and read back text, positions and layout probes via pdf.js.
 */

export const FONT_DIRECTORY = path.resolve(__dirname, "../../../../public/fonts/catalog")
export const TINY_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64")

export type Node = Record<string, unknown>
export const text = (value: string) => ({ text: value })
export const p = (id: string, ...children: unknown[]): Node => ({ id, type: "p", children })
export const ref = (target: string, form?: "number"): Node => ({ type: "ref", target, ...(form ? { form } : {}), children: [text("")] })
export const cite = (keys: string[], extra: Node = {}): Node => ({ type: "cite", keys, ...extra, children: [text("")] })
export const equation = (id: string, tex: string): Node => ({ id, type: "equation", texExpression: tex, children: [text("")] })
export const heading = (id: string, level: number, value: string): Node => ({ id, type: `h${level}`, children: [text(value)] })
export const image = (id: string, caption?: string, extra: Node = {}): Node => ({ id, type: "img", url: "https://example.test/a.png", ...(caption ? { caption } : {}), ...extra, children: [text("")] })
export const table = (id: string, caption?: string, cell = "CellValue", extra: Node = {}): Node => ({
  id, type: "table", ...(caption ? { caption } : {}), ...extra,
  children: [{ id: `${id}-r`, type: "tr", children: [{ id: `${id}-c`, type: "td", children: [{ id: `${id}-p`, type: "p", children: [text(cell)] }] }] }],
})
export const codeBlock = (id: string, ...lines: string[]): Node => ({ id, type: "code_block", children: lines.map((line, at) => ({ id: `${id}-l${at}`, type: "code_line", children: [text(line)] })) })
export const theorem = (id: string, kind: string, children: unknown[], extra: Node = {}): Node => ({ id, type: "theorem", kind, ...extra, children })

export const ENTRIES = [
  { key: "smith2020", type: "article", title: "A study of things", authors: ["Smith, Jane", "Doe, John"], year: 2020, venue: "Journal of Things", volume: "3", pages: "1-10" },
  { key: "lee2019", type: "book", title: "Big Book", authors: ["Lee, Kim"], year: 2019, publisher: "MIT Press" },
]
export const bibliography = (style = "ieee", id = "bib"): Node => ({ id, type: "bibliography", style, entries: ENTRIES, children: [text("")] })

export interface PdfTextItem { str: string; x: number; y: number; width: number; page: number }
export interface PdfPage { width: number; height: number }

export interface CompiledDocument {
  source: string
  diagnostics: TypstDiagnostic[]
  layout: TypstDiagnostic[]
  items: PdfTextItem[]
  pages: PdfPage[]
  /** Page text with all whitespace removed. */
  compact: string
}

const IMAGE_TYPES = ["img", "mermaid", "drawing"]

function imageIds(nodes: unknown, found: string[] = []): string[] {
  if (Array.isArray(nodes)) nodes.forEach((node) => imageIds(node, found))
  else if (nodes && typeof nodes === "object") {
    const node = nodes as Node
    if (IMAGE_TYPES.includes(String(node.type))) found.push(String(node.id))
    imageIds(node.children, found)
  }
  return found
}

export async function compileDocument(nodes: Node[], publishing: TypstSerializeOptions["publishing"] = {}, title = "Paper"): Promise<CompiledDocument> {
  const ids = imageIds(nodes)
  const assets = new Map(ids.map((id) => [id, { id, ext: "png" }]))
  const { source, diagnostics } = plateToTypst(nodes as Value, { title, publishing, assets })
  const compiler = NodeCompiler.create({ workspace: "/", fontArgs: [{ fontPaths: [FONT_DIRECTORY] }] })
  try {
    compiler.addSource("/main.typ", source)
    for (const id of ids) compiler.mapShadow(`/images/${id}.png`, TINY_PNG)
    const result = compiler.compile({ mainFilePath: "/main.typ" })
    const error = result.takeDiagnostics()
    if (result.hasError() || !result.result) throw new Error(`Typst compile failed: ${JSON.stringify(error ? compiler.fetchDiagnostics(error) : [])}\n${source}`)
    const probes = compiler.query(result.result, { selector: LAYOUT_PROBE_SELECTOR, field: "value" }) as unknown[]
    const pdf = await getDocument({ data: new Uint8Array(compiler.pdf(result.result)), useSystemFonts: false }).promise
    const items: PdfTextItem[] = []
    const pages: PdfPage[] = []
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const page = await pdf.getPage(number)
      const viewport = page.getViewport({ scale: 1 })
      pages.push({ width: viewport.width, height: viewport.height })
      const content = await page.getTextContent()
      for (const item of content.items) if ("str" in item && item.str.trim()) items.push({ str: item.str, x: item.transform[4], y: item.transform[5], width: item.width, page: number })
    }
    await pdf.destroy()
    return { source, diagnostics, layout: layoutProbeDiagnostics(probes), items, pages, compact: items.map((item) => item.str).join("").replace(/\s+/g, "") }
  } finally {
    compiler.evictCache(0)
  }
}
