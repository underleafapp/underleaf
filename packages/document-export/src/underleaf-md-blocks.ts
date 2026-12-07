import { serializeBibtexExact } from "@underleaf/document-core/bibtex-writer"
import { BIBLIOGRAPHY_NODE_DATA_SCHEMA } from "@underleaf/document-core/references"
import { escapeLineStart, escapeText, linkDestination, serializeInline } from "./underleaf-md-inline"
import { WRITABLE_ID, isRecord, type Json } from "./underleaf-md-shared"
import { formatDivAttributes, type DivAttributes } from "./underleaf-md-div"
import { visualBlockMarkdown } from "./underleaf-md-visual"
import { isTheoremKind } from "@underleaf/document-core/theorem"
import { isCalloutVariant } from "@underleaf/document-core/callout"

/** One top-level block of Underleaf Markdown. */
export interface CompactBlock {
  markdown: string
  /** Separator that follows the previous block: list items are tight, everything else is a paragraph break. */
  joinPrevious: "\n" | "\n\n"
  /** True when the block is a raw `underleaf` JSON fence. */
  fenced: boolean
  /** Top-level node ID the block was produced from. */
  id: string | undefined
}

const LIST_STYLES = new Set(["disc", "decimal", "todo"])
const HEADINGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"])

function hasOnly(node: Json, allowed: readonly string[]): boolean {
  return Object.keys(node).every((key) => allowed.includes(key))
}

export function fenceNode(node: unknown): string {
  return `\`\`\`underleaf\n${JSON.stringify(node)}\n\`\`\``
}

function inlineChildren(node: Json): string | null {
  return Array.isArray(node.children) ? serializeInline(node.children) : null
}

function plainText(children: unknown): string | null {
  if (typeof children === "string") return /[\n\r]/.test(children) ? null : children
  if (!Array.isArray(children)) return null
  let text = ""
  for (const child of children) {
    if (!isRecord(child) || typeof child.text !== "string" || !hasOnly(child, ["text"])) return null
    text += child.text
  }
  return /[\n\r]/.test(text) ? null : text
}

function isVoid(node: Json): boolean {
  const children = node.children
  return Array.isArray(children) && children.length === 1 && isRecord(children[0]) && children[0].text === "" && hasOnly(children[0], ["text"])
}

interface ListState { counters: number[]; previousIndent: number }

function listPrefix(node: Json, state: ListState): string | null {
  const indent = node.indent
  const style = node.listStyleType
  if (typeof indent !== "number" || !Number.isInteger(indent) || indent < 1 || indent > state.previousIndent + 1) return null
  if (typeof style !== "string" || !LIST_STYLES.has(style)) return null
  if (!hasOnly(node, ["id", "type", "children", "indent", "listStyleType", "listStart", "listRestartPolite", "checked"])) return null
  const pad = "    ".repeat(indent - 1)
  state.counters.length = indent
  if (style === "decimal") {
    const start = node.listStart
    const number = typeof start === "number" && Number.isInteger(start) && start >= 0 ? start : (state.counters[indent - 1] ?? 0) + 1
    state.counters[indent - 1] = number
    state.previousIndent = indent
    return `${pad}${number}. `
  }
  state.counters[indent - 1] = 0
  state.previousIndent = indent
  return style === "todo" ? `${pad}- [${node.checked === true ? "x" : " "}] ` : `${pad}- `
}

function quoteLines(text: string): string {
  return text.split("\n").map((line) => (line ? `> ${line}` : ">")).join("\n")
}

function tableMarkdown(node: Json, idSuffix: string): string | null {
  if (!hasOnly(node, ["id", "type", "caption", "children"]) || !Array.isArray(node.children) || node.children.length === 0) return null
  const caption = node.caption === undefined ? "" : plainText(node.caption)
  if (caption === null) return null
  const rows: string[][] = []
  const alignments: Array<string | undefined> = []
  for (const [rowIndex, row] of node.children.entries()) {
    if (!isRecord(row) || row.type !== "tr" || !hasOnly(row, ["id", "type", "children"]) || !Array.isArray(row.children) || row.children.length === 0) return null
    const cells: string[] = []
    for (const [cellIndex, cell] of row.children.entries()) {
      if (!isRecord(cell) || cell.type !== (rowIndex === 0 ? "th" : "td") || !hasOnly(cell, ["id", "type", "children"])) return null
      const paragraphs = cell.children
      const paragraph = Array.isArray(paragraphs) && paragraphs.length === 1 ? paragraphs[0] : undefined
      if (!isRecord(paragraph) || paragraph.type !== "p" || !hasOnly(paragraph, ["id", "type", "children", "align"])) return null
      const align = paragraph.align
      if (align !== undefined && align !== "left" && align !== "center" && align !== "right") return null
      if (rowIndex === 0) alignments[cellIndex] = align
      else if (alignments[cellIndex] !== align) return null
      const text = inlineChildren(paragraph)
      if (text === null || text.includes("\n")) return null
      cells.push(text.replace(/\|/g, "\\|"))
    }
    if (rows.length && cells.length !== rows[0]!.length) return null
    rows.push(cells)
  }
  const delimiter = rows[0]!.map((_cell, index) => ({ left: ":--", center: ":-:", right: "--:" }[alignments[index] as string] ?? "---"))
  const lines = [rows[0]!, delimiter, ...rows.slice(1)].map((cells) => `| ${cells.join(" | ")} |`)
  return `Table: ${escapeText(caption)}${idSuffix}\n\n${lines.join("\n")}`
}

function codeBlockMarkdown(node: Json, idSuffix: string): string | null {
  if (!hasOnly(node, ["id", "type", "lang", "children"]) || !Array.isArray(node.children)) return null
  const lang = node.lang
  if (lang !== undefined && (typeof lang !== "string" || !/^[\w+#.-]*$/.test(lang))) return null
  const lines: string[] = []
  for (const line of node.children) {
    if (!isRecord(line) || line.type !== "code_line" || !hasOnly(line, ["id", "type", "children"]) || !Array.isArray(line.children) || line.children.length !== 1) return null
    const leaf = line.children[0]
    if (!isRecord(leaf) || typeof leaf.text !== "string" || !hasOnly(leaf, ["text"]) || /[\n\r-]/.test(leaf.text)) return null
    lines.push(leaf.text)
  }
  if (!lines.length) return null
  const longest = Math.max(0, ...lines.map((line) => /^\s*(`+)/.exec(line)?.[1]?.length ?? 0))
  const fence = "`".repeat(Math.max(3, longest + 1))
  return `${fence}${lang ?? ""}${idSuffix}\n${lines.join("\n")}\n${fence}`
}

function bibliographyMarkdown(node: Json, id: string): string | null {
  if (!hasOnly(node, ["id", "type", "entries", "style", "title", "children"]) || !isVoid(node)) return null
  const parsed = BIBLIOGRAPHY_NODE_DATA_SCHEMA.safeParse(node)
  if (!parsed.success) return null
  const bibtex = serializeBibtexExact(parsed.data.entries)
  if (!bibtex) return null
  const style = parsed.data.style === undefined ? "" : /^[a-z-]+$/.test(parsed.data.style) ? ` style=${parsed.data.style}` : null
  const title = parsed.data.title === undefined ? "" : ` title=${JSON.stringify(parsed.data.title)}`
  if (style === null || /[\n\r-]/.test(title)) return null
  const fence = bibtex.includes("```") ? "~~~~" : "```"
  return `${fence}bibtex {#${id}}${style}${title}\n${bibtex}\n${fence}`
}

interface BlockResult { markdown: string; list: boolean }

/** Element types that sit inside a line of text rather than standing as a block. */
const INLINE_ELEMENTS = new Set(["a", "inline_equation", "ref", "cite", "footnoteReference", "footnote", "date", "mention"])
/** Block types each div may not hold (a column only ever sits in a row of columns). */
const DIV_FORBIDDEN: Readonly<Record<string, ReadonlySet<string>>> = {
  theorem: new Set(["theorem", "column", "column_group"]),
  callout: new Set(["column", "column_group"]),
  column: new Set(["column", "column_group"]),
}

const DIV_TYPES = new Set(["theorem", "callout", "column_group", "column"])

/** The body of a div: its child blocks, tight between list items. Null when any child has no faithful spelling. */
function divBody(children: readonly unknown[], forbidden: ReadonlySet<string>): string | null {
  const only = children.length === 1 ? children[0] : undefined
  // A fresh block from the editor holds one empty paragraph: that is an empty body.
  if (isRecord(only) && only.type === "p" && hasOnly(only, ["id", "type", "children"]) && isVoid(only)) return ""
  const state: ListState = { counters: [], previousIndent: 0 }
  let body = ""
  let previousList = false
  for (const child of children) {
    if (!isRecord(child) || typeof child.type !== "string" || forbidden.has(child.type)) return null
    const rendered = serializeNode(child, state, false)
    // A line of colons would close the div early; a nested div closes its own.
    if (!rendered || (!DIV_TYPES.has(child.type) && /(?:^|\n) {0,3}:{3,}/.test(rendered.markdown))) return null
    body += (body ? (rendered.list && previousList ? "\n" : "\n\n") : "") + rendered.markdown
    previousList = rendered.list
  }
  return body
}

function divMarkdown(attributes: DivAttributes, body: string): string {
  const open = `::: ${formatDivAttributes(attributes)}`
  return body ? `${open}\n${body}\n:::` : `${open}\n:::`
}

function optionalText(value: unknown): string | undefined | null {
  if (value === undefined) return undefined
  return typeof value === "string" && value !== "" ? value : null
}

function theoremMarkdown(node: Json, id: string | undefined): string | null {
  if (id === undefined || !hasOnly(node, ["id", "type", "kind", "title", "children"]) || !isTheoremKind(node.kind) || !Array.isArray(node.children) || !node.children.length) return null
  const title = optionalText(node.title)
  if (title === null) return null
  const body = divBody(node.children, DIV_FORBIDDEN.theorem!)
  return body === null ? null : divMarkdown({ kind: node.kind, id, ...(title === undefined ? {} : { title }) }, body)
}

/**
 * A callout holds its text directly (as the editor makes one) or a run of blocks. One plain
 * paragraph in block form has no spelling of its own: it would read back as direct text.
 */
function calloutMarkdown(node: Json, id: string | undefined): string | null {
  if (!hasOnly(node, ["id", "type", "variant", "icon", "title", "children"]) || !Array.isArray(node.children) || !node.children.length) return null
  if (node.variant !== undefined && !isCalloutVariant(node.variant)) return null
  const icon = optionalText(node.icon)
  const title = optionalText(node.title)
  if (icon === null || title === null) return null
  const blocks = node.children.some((child) => isRecord(child) && typeof child.type === "string" && !INLINE_ELEMENTS.has(child.type))
  let body: string | null
  if (blocks) {
    const only = node.children.length === 1 ? node.children[0] : undefined
    if (isRecord(only) && only.type === "p" && only.id === undefined && hasOnly(only, ["type", "children"])) return null
    body = divBody(node.children, DIV_FORBIDDEN.callout!)
  } else {
    body = serializeInline(node.children)
    if (body !== null && /(?:^|\n) {0,3}:{3,}/.test(body)) return null
    if (body) body = escapeLineStart(body)
  }
  if (body === null) return null
  const attributes: DivAttributes = {
    kind: "callout",
    ...(id === undefined ? {} : { id }),
    ...(node.variant === undefined ? {} : { variant: node.variant }),
    ...(icon === undefined ? {} : { icon }),
    ...(title === undefined ? {} : { title }),
  }
  return divMarkdown(attributes, body)
}

/** A row of side-by-side columns: `::: {.columns}` holding one `::: {.column width="50%"}` per column. */
function columnsMarkdown(node: Json, id: string | undefined): string | null {
  if (!hasOnly(node, ["id", "type", "children"]) || !Array.isArray(node.children) || !node.children.length) return null
  const columns: string[] = []
  for (const column of node.children) {
    if (!isRecord(column) || column.type !== "column" || !hasOnly(column, ["id", "type", "width", "children"]) || !Array.isArray(column.children) || !column.children.length) return null
    const columnId = column.id
    if (columnId !== undefined && (typeof columnId !== "string" || !WRITABLE_ID.test(columnId))) return null
    const width = optionalText(column.width)
    if (width === null) return null
    const body = divBody(column.children, DIV_FORBIDDEN.column!)
    if (body === null) return null
    columns.push(divMarkdown({ kind: "column", ...(columnId === undefined ? {} : { id: columnId }), ...(width === undefined ? {} : { width }) }, body))
  }
  return divMarkdown({ kind: "columns", ...(id === undefined ? {} : { id }) }, columns.join("\n\n"))
}

function serializeNode(node: Json, state: ListState, top = true): BlockResult | null {
  const id = typeof node.id === "string" ? node.id : undefined
  // Top-level blocks always carry an ID; nested ones are written without when they have none.
  if (id === undefined ? top : !WRITABLE_ID.test(id)) return null
  const suffix = id === undefined ? "" : ` {#${id}}`
  const type = node.type
  if (type !== "p" || node.listStyleType === undefined) state.previousIndent = 0
  if (type === "p") {
    if (node.listStyleType !== undefined || node.indent !== undefined) {
      const text = inlineChildren(node)
      if (text === null || text.includes("\n")) return null
      const prefix = listPrefix(node, state)
      return prefix === null ? null : { markdown: `${prefix}${escapeLineStart(text) === text ? text : text}${suffix}`, list: true }
    }
    if (!hasOnly(node, ["id", "type", "children"])) return null
    const text = inlineChildren(node)
    return text ? { markdown: `${escapeLineStart(text)}${suffix}`, list: false } : null
  }
  if (typeof type === "string" && HEADINGS.has(type)) {
    if (!hasOnly(node, ["id", "type", "children"])) return null
    const text = inlineChildren(node)
    return text && !text.includes("\n") ? { markdown: `${"#".repeat(Number(type.slice(1)))} ${text}${suffix}`, list: false } : null
  }
  switch (type) {
    case "blockquote": {
      if (!hasOnly(node, ["id", "type", "children"]) || !Array.isArray(node.children) || !node.children.length) return null
      const paragraphs: string[] = []
      for (const child of node.children) {
        if (!isRecord(child) || child.type !== "p" || !hasOnly(child, ["id", "type", "children"])) return null
        const text = inlineChildren(child)
        if (!text) return null
        paragraphs.push(quoteLines(text))
      }
      return { markdown: `${paragraphs.join("\n>\n")}${suffix}`, list: false }
    }
    case "hr":
      return hasOnly(node, ["id", "type", "children"]) && isVoid(node) ? { markdown: id === undefined ? "---" : `---\n{#${id}}`, list: false } : null
    case "equation": {
      const tex = node.texExpression
      if (!hasOnly(node, ["id", "type", "texExpression", "children"]) || !isVoid(node) || typeof tex !== "string") return null
      if (!tex || tex !== tex.trim() || /(?:^|\n)\s*\$\$|\$\$\s*$|[\r-]/.test(tex)) return null
      return { markdown: `$$\n${tex}\n$$${suffix}`, list: false }
    }
    case "img": {
      if (!hasOnly(node, ["id", "type", "url", "caption", "preview", "children"]) || !isVoid(node) || typeof node.url !== "string") return null
      if (node.preview !== undefined && node.preview !== node.url) return null
      const caption = node.caption === undefined ? "" : plainText(node.caption)
      const destination = linkDestination(node.url)
      return caption === null || destination === null ? null : { markdown: `![${escapeText(caption)}](${destination})${suffix}`, list: false }
    }
    case "table": {
      const markdown = tableMarkdown(node, suffix)
      return markdown ? { markdown, list: false } : null
    }
    case "code_block": {
      const markdown = codeBlockMarkdown(node, suffix)
      return markdown ? { markdown, list: false } : null
    }
    case "footnoteDefinition": {
      const identifier = node.identifier
      const paragraph = Array.isArray(node.children) && node.children.length === 1 ? node.children[0] : undefined
      if (!hasOnly(node, ["id", "type", "identifier", "children"]) || typeof identifier !== "string" || !/^[^\s[\]\\^-][^\s[\]\\-]*$/.test(identifier)) return null
      if (!isRecord(paragraph) || paragraph.type !== "p" || !hasOnly(paragraph, ["id", "type", "children"])) return null
      const text = inlineChildren(paragraph)
      return text && !text.includes("\n") ? { markdown: `[^${identifier}]: ${text}${suffix}`, list: false } : null
    }
    case "theorem":
    case "callout":
    case "column_group": {
      const markdown = type === "theorem" ? theoremMarkdown(node, id) : type === "callout" ? calloutMarkdown(node, id) : columnsMarkdown(node, id)
      return markdown ? { markdown, list: false } : null
    }
    case "bibliography": {
      const markdown = id === undefined ? null : bibliographyMarkdown(node, id)
      return markdown ? { markdown, list: false } : null
    }
    case "barchart":
    case "plot":
    case "drawing":
    case "mermaid":
    case "terminal":
    case "entry": {
      const markdown = id === undefined ? null : visualBlockMarkdown(node, id)
      return markdown ? { markdown, list: false } : null
    }
    default:
      return null
  }
}

/**
 * One block per top-level node. Anything without a faithful spelling is kept
 * as an `underleaf` JSON fence, which the parser accepts back unchanged.
 */
export function serializeBlocks(nodes: readonly unknown[]): CompactBlock[] {
  const state: ListState = { counters: [], previousIndent: 0 }
  let previousList = false
  return nodes.map((node) => {
    const record = isRecord(node) ? node : {}
    const rendered = isRecord(node) ? serializeNode(record, state) : null
    if (!rendered) state.previousIndent = 0
    const list = rendered?.list === true
    const block: CompactBlock = {
      markdown: rendered?.markdown ?? fenceNode(node),
      joinPrevious: list && previousList ? "\n" : "\n\n",
      fenced: rendered === null,
      id: typeof record.id === "string" ? record.id : undefined,
    }
    previousList = list
    return block
  })
}

export function joinBlocks(blocks: readonly CompactBlock[]): string {
  return blocks.map((block, index) => (index === 0 ? "" : block.joinPrevious) + block.markdown).join("")
}
