import mammoth from "mammoth"
import JSZip from "jszip"
import type { Value } from "platejs"
import { createHtmlCodec } from "./html"
import { HEADLESS_STATIC_EDITOR_KIT } from "./headless-editor-kit"
import { latexMathError } from "./math-check"
import { ommlToLatex } from "./docx-omml"

/**
 * DOCX import through the same HTML-to-Plate path as HTML files: Mammoth turns
 * the Word file into semantic HTML (headings, lists with nesting, tables,
 * links, bold and italic, images as data URIs), and the shared HTML codec
 * builds the nodes. Three things Mammoth drops are repaired around it:
 * Word equations (converted to LaTeX), footnotes (turned into footnote
 * nodes) and monospaced paragraphs (turned into code blocks).
 */

export interface DocxImportDiagnostic {
  code: string
  severity: "info" | "warning"
  message: string
}

export interface DocxPlateResult {
  content: Value
  title: string
  diagnostics: DocxImportDiagnostic[]
}

export interface DocxHtmlOptions {
  /** Mammoth input for these bytes (`{ buffer }` in Node). */
  createMammothInput: (bytes: Uint8Array) => Parameters<typeof mammoth.convertToHtml>[0]
}

const MATH_NAMESPACE = "http://schemas.openxmlformats.org/officeDocument/2006/math"
const WORD_NAMESPACE = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
const MATH_BLOCK = /<m:oMathPara\b[\s\S]*?<\/m:oMathPara>|<m:oMath\b[\s\S]*?<\/m:oMath>/g
const PARAGRAPH = /<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g
const RUN = /<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g
const MONOSPACE_FONT = /w:ascii="(?:Courier[^"]*|Consolas|Menlo|Monaco|Source Code[^"]*|SF Mono|JetBrains Mono|Fira Code|Lucida Console|DejaVu Sans Mono)"/i
const MATH_TOKEN = /\[\[UL-MATH-(\d+)\]\]/g
const FOOTNOTE_TOKEN = /\[\[UL-FN-([A-Za-z0-9_-]+)\]\]/g
const CODE_STYLE_ID = "ULCode"
const QUIET_MESSAGES = /was referenced but not defined|^Unrecognised (?:paragraph|run) style/

const STYLE_MAP = [
  "p[style-name='Title'] => h1:fresh",
  "p[style-name='Subtitle'] => h2:fresh",
  "p[style-name='Block Text'] => blockquote:fresh",
  "p[style-name='Quote'] => blockquote:fresh",
  "p[style-name='Intense Quote'] => blockquote:fresh",
  "p[style-name='Source Code'] => pre:separator('\\n')",
  "p[style-name='Code'] => pre:separator('\\n')",
  "p[style-name='Code Block'] => pre:separator('\\n')",
  "p[style-name='Preformatted Text'] => pre:separator('\\n')",
  "p[style-name='HTML Preformatted'] => pre:separator('\\n')",
  `p.${CODE_STYLE_ID} => pre:separator('\\n')`,
  "r[style-name='Source Code Char'] => code",
  "r[style-name='Verbatim Char'] => code",
]

interface MathEntry {
  /** LaTeX, or undefined when the equation could not be converted. */
  latex?: string
  display: boolean
  text: string
}

function parseFragment(xml: string): Element | null {
  const wrapper = `<root xmlns:m="${MATH_NAMESPACE}" xmlns:w="${WORD_NAMESPACE}">${xml}</root>`
  try {
    const document = new DOMParser().parseFromString(wrapper, "text/xml")
    return document.documentElement?.firstElementChild ?? null
  } catch {
    return null
  }
}

/** Replace each equation in word/document.xml with a text token and record its LaTeX. */
function extractMath(xml: string, entries: MathEntry[]): string {
  return xml.replace(MATH_BLOCK, (fragment) => {
    const element = parseFragment(fragment)
    const display = fragment.startsWith("<m:oMathPara")
    const index = entries.length
    if (!element) {
      entries.push({ display, text: "" })
    } else {
      const converted = ommlToLatex(element)
      const valid = converted.latex && !converted.unsupported && latexMathError(converted.latex, display) === undefined
      entries.push({ display, text: converted.text, ...(valid ? { latex: converted.latex } : {}) })
    }
    return `<w:r><w:t xml:space="preserve">[[UL-MATH-${index}]]</w:t></w:r>`
  })
}

/** Word has no code-block style by default, so a paragraph set entirely in a monospaced font becomes one. */
function markMonospaceParagraphs(xml: string): string {
  return xml.replace(PARAGRAPH, (paragraph) => {
    const runs = (paragraph.match(RUN) ?? []).filter((run) => /<w:t[ >]/.test(run))
    if (runs.length === 0 || !runs.every((run) => MONOSPACE_FONT.test(run)) || paragraph.includes("<w:numPr>")) return paragraph
    const style = `<w:pStyle w:val="${CODE_STYLE_ID}"/>`
    if (/<w:pPr>/.test(paragraph)) return paragraph.replace(/<w:pPr>(?:<w:pStyle\b[^>]*\/>)?/, `<w:pPr>${style}`)
    return paragraph.replace(/^(<w:p(?:\s[^>]*)?>)/, `$1<w:pPr>${style}</w:pPr>`)
  })
}

async function prepareDocx(bytes: Uint8Array, math: MathEntry[]): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(bytes)
  const document = zip.file("word/document.xml")
  if (!document) return bytes
  const xml = await document.async("string")
  const prepared = markMonospaceParagraphs(extractMath(xml, math))
  if (prepared === xml) return bytes
  zip.file("word/document.xml", prepared)
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" })
}

function isElement(node: unknown): node is Record<string, unknown> & { children: unknown[] } {
  return typeof node === "object" && node !== null && Array.isArray((node as { children?: unknown }).children)
}

function textOf(node: unknown): string {
  if (typeof node !== "object" || node === null) return ""
  const record = node as { text?: unknown; children?: unknown }
  if (typeof record.text === "string") return record.text
  return Array.isArray(record.children) ? record.children.map(textOf).join("") : ""
}

/** Split text leaves on tokens, replacing each token by `make(...)`; marks stay on the surrounding text. */
function expandTokens(children: unknown[], pattern: RegExp, make: (match: RegExpExecArray) => unknown | undefined): unknown[] {
  const result: unknown[] = []
  for (const child of children) {
    const record = child as { text?: unknown }
    if (typeof record?.text !== "string" || !record.text.includes("[[UL-")) {
      result.push(isElement(child) ? { ...child, children: expandTokens(child.children, pattern, make) } : child)
      continue
    }
    const { text, ...marks } = child as { text: string }
    let cursor = 0
    pattern.lastIndex = 0
    for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
      const node = make(match)
      if (node === undefined) continue
      if (match.index > cursor) result.push({ ...marks, text: text.slice(cursor, match.index) })
      else if (result.length === 0 || typeof (result[result.length - 1] as { text?: unknown }).text !== "string") result.push({ ...marks, text: "" })
      result.push(node)
      cursor = match.index + match[0].length
    }
    result.push({ ...marks, text: text.slice(cursor) })
  }
  return result
}

function applyMath(content: unknown[], math: readonly MathEntry[], diagnostics: DocxImportDiagnostic[]): unknown[] {
  const reported = new Set<number>()
  const blocks = content.flatMap((block): unknown[] => {
    if (!isElement(block)) return [block]
    const only = /^\[\[UL-MATH-(\d+)\]\]$/.exec(textOf(block).trim())
    const entry = only ? math[Number(only[1])] : undefined
    // Alone in its paragraph, an equation is display math, as it is in Word.
    if (block.type === "p" && entry?.latex) {
      return [{ id: crypto.randomUUID(), type: "equation", texExpression: entry.latex, children: [{ text: "" }] }]
    }
    return [{
      ...block,
      children: expandTokens(block.children, MATH_TOKEN, (match) => {
        const index = Number(match[1])
        const found = math[index]
        if (found?.latex) return { type: "inline_equation", texExpression: found.latex, children: [{ text: "" }] }
        if (!reported.has(index)) {
          reported.add(index)
          diagnostics.push({ code: "docx-math-fallback", severity: "warning", message: `A Word equation could not be converted to LaTeX and was kept as plain text: ${found?.text || "(empty)"}` })
        }
        return { text: found?.text ?? "" }
      }),
    }]
  })
  return blocks
}

function applyFootnotes(content: unknown[], definitions: ReadonlyMap<string, unknown[]>): unknown[] {
  const order: string[] = []
  const blocks = content.map((block) => isElement(block)
    ? {
      ...block,
      children: expandTokens(block.children, FOOTNOTE_TOKEN, (match) => {
        if (!definitions.has(match[1]!)) return undefined
        if (!order.includes(match[1]!)) order.push(match[1]!)
        return { type: "footnoteReference", identifier: String(order.indexOf(match[1]!) + 1), children: [{ text: "" }] }
      }),
    }
    : block)
  const notes = order.map((id, index) => ({
    id: crypto.randomUUID(), type: "footnoteDefinition", identifier: String(index + 1), children: definitions.get(id)!,
  }))
  return [...blocks, ...notes]
}

const LIST_TOKEN = /^\[\[UL-LI:(decimal|disc):(\d+):(\d+)\]\]/

/** Mammoth's nested `ol`/`ul` become flat paragraphs that start with a token carrying style, level and number. */
function flattenLists(root: Element, document: Document): void {
  const paragraphs = (list: Element, level: number): Element[] => {
    const ordered = list.tagName.toLowerCase() === "ol"
    let number = Number.parseInt(list.getAttribute("start") ?? "1", 10) || 1
    const out: Element[] = []
    for (const item of Array.from(list.children).filter((entry) => entry.tagName.toLowerCase() === "li")) {
      const own = item.cloneNode(true) as Element
      const nested = Array.from(own.querySelectorAll(":scope > ul, :scope > ol"))
      nested.forEach((entry) => entry.remove())
      own.querySelectorAll(":scope > p").forEach((block) => block.replaceWith(...Array.from(block.childNodes)))
      const paragraph = document.createElement("p")
      paragraph.innerHTML = `[[UL-LI:${ordered ? "decimal" : "disc"}:${level}:${number}]]${own.innerHTML}`
      out.push(paragraph)
      for (const entry of Array.from(item.children).filter((child) => /^(?:ul|ol)$/i.test(child.tagName))) out.push(...paragraphs(entry, level + 1))
      number += 1
    }
    return out
  }
  for (const list of Array.from(root.querySelectorAll("ul, ol")).filter((entry) => !entry.parentElement?.closest("ul, ol"))) {
    list.replaceWith(...paragraphs(list, 1))
  }
}

/** Word does not mark header rows; a first row set entirely in bold is one. */
function markHeaderRows(root: Element, document: Document): void {
  for (const table of Array.from(root.querySelectorAll("table")).filter((entry) => !entry.querySelector("th"))) {
    const cells = Array.from(table.querySelector("tr")?.children ?? [])
    const boldOnly = (cell: Element) => {
      const bold = Array.from(cell.querySelectorAll("strong")).map((entry) => entry.textContent ?? "").join("").trim()
      return bold.length > 0 && bold === (cell.textContent ?? "").trim()
    }
    if (cells.length === 0 || !cells.every(boldOnly)) continue
    for (const cell of cells) {
      const header = document.createElement("th")
      header.innerHTML = cell.innerHTML
      cell.replaceWith(header)
    }
  }
}

/** Repair what Mammoth leaves flat: footnotes (references become text tokens), lists and header rows. */
function prepareHtml(html: string): { html: string; notes: Map<string, string> } {
  const document = new DOMParser().parseFromString(`<div data-root="1">${html}</div>`, "text/html")
  const root = document.querySelector("[data-root]")
  const notes = new Map<string, string>()
  if (!root) return { html, notes }
  for (const item of Array.from(root.querySelectorAll("li[id^='footnote-'], li[id^='endnote-']"))) {
    const id = item.id.replace(/^(?:foot|end)note-/, "")
    item.querySelectorAll("a[href^='#footnote-ref-'], a[href^='#endnote-ref-']").forEach((back) => back.remove())
    notes.set(id, item.innerHTML)
    const list = item.parentElement
    item.remove()
    if (list && list.children.length === 0) list.remove()
  }
  for (const link of Array.from(root.querySelectorAll("a[id^='footnote-ref-'], a[id^='endnote-ref-']"))) {
    const id = link.id.replace(/^(?:foot|end)note-ref-/, "")
    const target = link.parentElement?.tagName.toLowerCase() === "sup" ? link.parentElement : link
    target.replaceWith(document.createTextNode(notes.has(id) ? `[[UL-FN-${id}]]` : ""))
  }
  markHeaderRows(root, document)
  flattenLists(root, document)
  return { html: root.innerHTML, notes }
}

/** Turn list tokens into Plate's indent-list paragraphs, and lift lone images out of their paragraph. */
function finishBlocks(nodes: unknown[]): unknown[] {
  return nodes.map((node) => {
    if (!isElement(node)) return node
    const children = finishBlocks(node.children)
    if (node.type !== "p") return { ...node, children }
    const first = children[0] as { text?: unknown } | undefined
    const token = typeof first?.text === "string" ? LIST_TOKEN.exec(first.text) : null
    if (token) {
      const ordered = token[1] === "decimal"
      const rest = [{ ...first, text: (first!.text as string).slice(token[0].length) }, ...children.slice(1)]
      return { ...node, children: rest, indent: Number(token[2]), listStyleType: token[1], ...(ordered ? { listStart: Number(token[3]) } : {}) }
    }
    const meaningful = children.filter((child) => textOf(child).trim() !== "" || isElement(child) || (child as { type?: unknown }).type !== undefined)
    const only = meaningful.length === 1 ? meaningful[0] as { type?: unknown; url?: unknown } : undefined
    if (only?.type === "img") return { ...only, id: (only as { id?: unknown }).id ?? crypto.randomUUID() }
    return { ...node, children }
  })
}

function firstHeading(content: readonly unknown[]): string {
  const heading = content.find((node) => isElement(node) && node.type === "h1")
  return textOf(heading).trim().slice(0, 500)
}

/** Convert a DOCX file to Plate content. Needs DOM globals (`DOMParser`) for the HTML codec. */
export async function docxToPlateContent(bytes: Uint8Array, fileName: string, options: DocxHtmlOptions): Promise<DocxPlateResult> {
  const math: MathEntry[] = []
  const prepared = await prepareDocx(bytes, math)
  const converted = await mammoth.convertToHtml(options.createMammothInput(prepared), {
    includeDefaultStyleMap: true,
    externalFileAccess: false,
    styleMap: STYLE_MAP,
    convertImage: mammoth.images.imgElement(async (image) => ({ src: `data:${image.contentType};base64,${await image.readAsBase64String()}` })),
  })
  const diagnostics: DocxImportDiagnostic[] = converted.messages.filter((message) => message.message).map((message) => ({
    code: "docx-conversion-warning",
    severity: QUIET_MESSAGES.test(message.message) ? "info" : "warning",
    message: message.message,
  }))
  if (/<\/?(?:ins|del)\b/.test(converted.value)) {
    diagnostics.push({ code: "docx-tracked-changes", severity: "warning", message: "Tracked changes were flattened into the text; review the result carefully." })
  }

  const { html, notes } = prepareHtml(converted.value)
  const codec = createHtmlCodec({ plugins: HEADLESS_STATIC_EDITOR_KIT })
  const definitions = new Map<string, unknown[]>()
  for (const [id, noteHtml] of notes) {
    const blocks = codec.htmlToPlateValue(noteHtml) as unknown[]
    definitions.set(id, blocks.length ? blocks : [{ type: "p", children: [{ text: "" }] }])
  }
  const parsed = codec.htmlToPlateValue(html) as unknown[]
  const content = finishBlocks(applyFootnotes(applyMath(parsed, math, diagnostics), definitions)) as Value
  const title = firstHeading(content) || fileName.replace(/\.docx$/i, "").trim() || "Imported document"
  return { content, title, diagnostics }
}
