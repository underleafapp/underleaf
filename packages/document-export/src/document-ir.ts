import type { Value } from "platejs"

import {
  documentNodeText,
  firstNodeString,
  isNodeRecord,
  nodeChildren,
  nodeId,
  nodeType,
} from "./node-utils"

/** JSON values are the only node metadata allowed to cross a codec seam. */
export type IrJsonValue = string | number | boolean | null | readonly IrJsonValue[] | { readonly [key: string]: IrJsonValue }
export type IrAttributes = Readonly<Record<string, IrJsonValue>>

export interface IrText {
  readonly kind: "text"
  readonly text: string
  readonly marks?: IrAttributes
}

export interface IrAssetReference {
  /** A durable or preview URL owned by the asset service. */
  readonly uri?: string
  /** A transient file/blob handle owned by the importing adapter. */
  readonly handle?: unknown
}

/**
 * Table rows and cells are structural Plate nodes, not just strings. Keeping
 * their metadata here is important: merged cells, alignment, fills, and
 * nested paragraph content must survive codecs such as HTML and DOCX.
 */
export interface IrTableCell {
  readonly type: string
  readonly children: readonly IrContent[]
  readonly attributes?: IrAttributes
}

export interface IrTableRow {
  readonly type: string
  readonly cells: readonly IrTableCell[]
  readonly attributes?: IrAttributes
}

interface IrBase {
  readonly id: string
  readonly attributes?: IrAttributes
}

export type IrContent = IrText | IrBlock

export type IrBlock =
  | (IrBase & { readonly kind: "paragraph"; readonly children: readonly IrContent[] })
  | (IrBase & { readonly kind: "heading"; readonly level: 1 | 2 | 3 | 4 | 5 | 6; readonly children: readonly IrContent[] })
  | (IrBase & { readonly kind: "list-item"; readonly ordered: boolean; readonly listStyleType?: string; readonly indent?: number; readonly children: readonly IrContent[] })
  | (IrBase & { readonly kind: "code"; readonly language: string; readonly lines: readonly string[]; readonly codeLines?: readonly IrContent[] })
  | (IrBase & { readonly kind: "equation"; readonly expression: string; readonly inline?: boolean })
  | (IrBase & {
    readonly kind: "table"
    /** Legacy convenience representation for codec-originated plain tables. */
    readonly headers: readonly string[]
    readonly rows: readonly (readonly string[])[]
    /** Lossless Plate representation when the source has table metadata. */
    readonly tableRows?: readonly IrTableRow[]
  })
  | (IrBase & { readonly kind: "image"; readonly asset: IrAssetReference; readonly caption?: string; readonly captionContent?: IrJsonValue; readonly preview?: string })
  | (IrBase & { readonly kind: "blockquote"; readonly children: readonly IrContent[] })
  | (IrBase & { readonly kind: "footnote"; readonly label?: string; readonly children: readonly IrContent[] })
  | (IrBase & { readonly kind: "horizontal-rule" })
  | (IrBase & { readonly kind: "page-break" })
  /** Product nodes not understood by a codec stay typed and lossless. */
  | (IrBase & { readonly kind: "container"; readonly nodeType: string; readonly children: readonly IrContent[] })

export type DocumentIr = readonly IrBlock[]

function textChildren(children: readonly IrText[]): Array<{ text: string; [key: string]: IrJsonValue }> {
  return children.length > 0
    ? children.map((child) => ({ text: child.text, ...(child.marks ?? {}) }))
    : [{ text: "" }]
}

function contentToPlate(content: IrContent): Record<string, unknown> {
  if (content.kind === "text") return { text: content.text, ...(content.marks ?? {}) }
  return blockToPlate(content)
}

function contentChildren(children: readonly IrContent[]): Record<string, unknown>[] {
  return children.length > 0 ? children.map(contentToPlate) : [{ text: "" }]
}

function isInlineContent(child: IrContent): boolean {
  return child.kind === "text"
    || (child.kind === "equation" && !!child.inline)
    || (child.kind === "container" && ["a", "date", "footnoteReference", "footnoteInput"].includes(child.nodeType))
}

function blockquoteChildren(children: readonly IrContent[], quoteId: string): Record<string, unknown>[] {
  const blocks: Record<string, unknown>[] = []
  let inline: IrContent[] = []
  let paragraphIndex = 0
  const flushInline = () => {
    if (inline.length === 0) return
    blocks.push({
      id: `${quoteId}-text${paragraphIndex === 0 ? "" : `-${paragraphIndex}`}`,
      type: "p",
      children: contentChildren(inline),
    })
    paragraphIndex += 1
    inline = []
  }
  for (const child of children) {
    if (isInlineContent(child)) inline.push(child)
    else {
      flushInline()
      blocks.push(contentToPlate(child))
    }
  }
  flushInline()
  return blocks.length > 0 ? blocks : [{ id: `${quoteId}-text`, type: "p", children: [{ text: "" }] }]
}

function withAttributes(
  node: Record<string, unknown>,
  id: string,
  attributes?: IrAttributes,
): Record<string, unknown> {
  return { ...(attributes ?? {}), ...node, id }
}

function blockToPlate(node: IrBlock): Record<string, unknown> {
  switch (node.kind) {
    case "paragraph":
      return withAttributes({ type: "p", children: contentChildren(node.children) }, node.id, node.attributes)
    case "heading":
      return withAttributes({ type: `h${node.level}`, children: contentChildren(node.children) }, node.id, node.attributes)
    case "list-item":
      return withAttributes({
        type: "p",
        listStyleType: node.listStyleType ?? (node.ordered ? "decimal" : "disc"),
        indent: node.indent ?? 1,
        children: contentChildren(node.children),
      }, node.id, node.attributes)
    case "code":
      return withAttributes({
        type: "code_block",
        // No language means "detect it"; an unlabeled fence or DOCX code paragraph has none.
        ...(node.language ? { lang: node.language } : {}),
        children: node.codeLines?.length ? node.codeLines.map(contentToPlate) : (node.lines.length ? node.lines : [""]).map((line) => ({ type: "code_line", children: [{ text: line }] })),
      }, node.id, node.attributes)
    case "equation":
      return withAttributes({
        type: node.inline ? "inline_equation" : "equation",
        texExpression: node.expression,
        children: [{ text: "" }],
      }, node.id, node.attributes)
    case "table":
      return withAttributes({
        type: "table",
        children: node.tableRows
          ? node.tableRows.map((row) => ({
            ...(row.attributes ?? {}),
            type: row.type,
            children: row.cells.map((cell) => ({
              ...(cell.attributes ?? {}),
              type: cell.type,
              children: contentChildren(cell.children),
            })),
          }))
          : [
            ...(node.headers.length > 0
              ? [{ type: "tr", children: node.headers.map((header) => ({ type: "th", children: [{ text: header }] })) }]
              : []),
            ...node.rows.map((row) => ({
              type: "tr",
              children: row.map((cell) => ({ type: "td", children: [{ text: cell }] })),
            })),
          ],
      }, node.id, node.attributes)
    case "image":
      return withAttributes({
        type: "img",
        ...(node.asset.uri ? { url: node.asset.uri, preview: node.asset.uri } : {}),
        ...(node.asset.handle !== undefined ? { file: node.asset.handle } : {}),
        ...(node.preview !== undefined ? { preview: node.preview } : {}),
        ...(node.captionContent !== undefined ? { caption: node.captionContent } : node.caption ? { caption: textChildren([{ kind: "text", text: node.caption }]) } : {}),
        children: [{ text: "" }],
      }, node.id, node.attributes)
    case "blockquote":
      return withAttributes({
        type: "blockquote",
        children: blockquoteChildren(node.children, node.id),
      }, node.id, node.attributes)
    case "footnote":
      return withAttributes({
        type: "footnote",
        ...(node.label ? { label: node.label } : {}),
        children: contentChildren(node.children),
      }, node.id, node.attributes)
    case "horizontal-rule":
      return withAttributes({ type: "hr", children: [{ text: "" }] }, node.id, node.attributes)
    case "page-break":
      return withAttributes({ type: "pagebreak", children: [{ text: "" }] }, node.id, node.attributes)
    case "container":
      return withAttributes({ type: node.nodeType, children: contentChildren(node.children) }, node.id, node.attributes)
  }
}

/** Convert the codec-neutral IR to the canonical Plate value at one adapter boundary. */
export function documentIrToPlateValue(ir: DocumentIr): Value {
  return ir.map(blockToPlate) as Value
}

function asJsonValue(value: unknown): IrJsonValue | undefined {
  if (typeof value === "number" && !Number.isFinite(value)) return undefined
  if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value
  if (Array.isArray(value)) {
    const items = value.map(asJsonValue)
    return items.every((item): item is IrJsonValue => item !== undefined) ? items : undefined
  }
  if (!isNodeRecord(value) || (typeof Blob !== "undefined" && value instanceof Blob) || (typeof File !== "undefined" && value instanceof File)) return undefined
  const result: Record<string, IrJsonValue> = {}
  for (const [key, item] of Object.entries(value)) {
    const json = asJsonValue(item)
    if (json !== undefined) result[key] = json
  }
  return result
}

function nodeAttributes(node: Record<string, unknown>, excluded: ReadonlySet<string>): IrAttributes | undefined {
  const entries = Object.entries(node)
    .filter(([key]) => !excluded.has(key))
    .map(([key, value]) => [key, asJsonValue(value)] as const)
    .filter((entry): entry is readonly [string, IrJsonValue] => entry[1] !== undefined)
  return entries.length > 0 ? Object.fromEntries(entries) : undefined
}

const ELEMENT_KEYS = new Set(["id", "type", "children"])
const IMAGE_KEYS = new Set([...ELEMENT_KEYS, "url", "imageUrl", "preview", "file", "caption"])
const EQUATION_KEYS = new Set([...ELEMENT_KEYS, "texExpression"])
const CODE_KEYS = new Set([...ELEMENT_KEYS, "lang"])
const LIST_KEYS = new Set([...ELEMENT_KEYS, "listStyleType", "indent"])
// Row/cell IDs are part of the persisted Plate tree. Unlike top-level node
// IDs, they are not represented by IrBase, so keep them with cell metadata.
const TABLE_CHILD_KEYS = new Set(["type", "children"])

function elementId(node: Record<string, unknown>, createId: () => string): string {
  return nodeId(node) ?? createId()
}

function irText(node: Record<string, unknown>): IrText {
  const marks = nodeAttributes(node, new Set(["text"]))
  return { kind: "text", text: typeof node.text === "string" ? node.text : "", ...(marks ? { marks } : {}) }
}

function childContent(node: Record<string, unknown>, createId: () => string): IrContent[] {
  if (!Array.isArray(node.children)) return [{ kind: "text", text: "" }]
  const children = nodeChildren(node)
  return children.map((child) => {
    if (!isNodeRecord(child)) return { kind: "text", text: String(child ?? "") }
    return nodeType(child) && Array.isArray(child.children)
      ? nodeToIr(child, createId)
      : irText(child)
  })
}

function nodeToIr(node: Record<string, unknown>, createId: () => string): IrBlock {
  const id = elementId(node, createId)
  const type = nodeType(node, "p")
  const children = childContent(node, createId)

  if (type === "p") {
    const listStyle = typeof node.listStyleType === "string" ? node.listStyleType : undefined
    if (listStyle) return {
      kind: "list-item",
      id,
      ordered: !["disc", "circle", "square", "todo", "none"].includes(listStyle),
      listStyleType: listStyle,
      indent: typeof node.indent === "number" ? node.indent : undefined,
      children,
      attributes: nodeAttributes(node, LIST_KEYS),
    }
    return { kind: "paragraph", id, children, attributes: nodeAttributes(node, ELEMENT_KEYS) }
  }
  const heading = /^h([1-6])$/.exec(type)
  if (heading) return { kind: "heading", id, level: Number(heading[1]) as 1 | 2 | 3 | 4 | 5 | 6, children, attributes: nodeAttributes(node, ELEMENT_KEYS) }
  if (type === "blockquote") {
    return { kind: "blockquote", id, children, attributes: nodeAttributes(node, ELEMENT_KEYS) }
  }
  if (type === "code_block") {
    const lines = Array.isArray(node.children) ? node.children.map(documentNodeText) : [""]
    return { kind: "code", id, language: typeof node.lang === "string" ? node.lang : "", lines, codeLines: children, attributes: nodeAttributes(node, CODE_KEYS) }
  }
  if (type === "equation" || type === "inline_equation") {
    return { kind: "equation", id, expression: typeof node.texExpression === "string" ? node.texExpression : "", inline: type === "inline_equation", attributes: nodeAttributes(node, EQUATION_KEYS) }
  }
  if (type === "table") {
    const rows = Array.isArray(node.children) ? node.children : []
    const headers: string[] = []
    const body: string[][] = []
    const tableRows: IrTableRow[] = []
    for (const row of rows) {
      if (!isNodeRecord(row)) continue
      const cells = nodeChildren(row)
      const values = cells.map(documentNodeText)
      const isHeader = cells.some((cell) => ["th", "table_header_cell"].includes(nodeType(cell)))
      if (isHeader) headers.push(...values)
      else body.push(values)
      tableRows.push({
        type: nodeType(row, "tr"),
        attributes: nodeAttributes(row, TABLE_CHILD_KEYS),
        cells: cells.map((cell): IrTableCell => {
          const cellRecord = isNodeRecord(cell)
            ? cell
            : { type: "td", children: [{ text: String(cell ?? "") }] }
          return {
            type: nodeType(cellRecord, "td"),
            children: childContent(cellRecord, createId),
            attributes: nodeAttributes(cellRecord, TABLE_CHILD_KEYS),
          }
        }),
      })
    }
    return { kind: "table", id, headers, rows: body, tableRows, attributes: nodeAttributes(node, ELEMENT_KEYS) }
  }
  if (type === "img") {
    const uri = firstNodeString(node, ["url", "imageUrl", "preview"])
    return { kind: "image", id, asset: { ...(uri ? { uri } : {}), ...(node.file !== undefined ? { handle: node.file } : {}) }, ...(node.caption !== undefined ? { caption: documentNodeText(node.caption), ...(Array.isArray(node.caption) ? { captionContent: asJsonValue(node.caption) } : {}) } : {}), ...(typeof node.preview === "string" ? { preview: node.preview } : {}), attributes: nodeAttributes(node, IMAGE_KEYS) }
  }
  if (type === "hr") return { kind: "horizontal-rule", id, attributes: nodeAttributes(node, ELEMENT_KEYS) }
  if (type === "pagebreak") return { kind: "page-break", id, attributes: nodeAttributes(node, ELEMENT_KEYS) }
  if (type === "footnote") return { kind: "footnote", id, label: typeof node.label === "string" ? node.label : undefined, children, attributes: nodeAttributes(node, ELEMENT_KEYS) }
  return { kind: "container", id, nodeType: type, children, attributes: nodeAttributes(node, ELEMENT_KEYS) }
}

/** Convert canonical Plate nodes to typed IR before a codec traverses them. */
export function plateValueToDocumentIr(value: Value, createId: () => string = () => globalThis.crypto.randomUUID()): DocumentIr {
  if (!Array.isArray(value)) return []
  return value.map((node) => {
    if (!isNodeRecord(node)) return { kind: "paragraph", id: createId(), children: [{ kind: "text", text: String(node ?? "") }] }
    return nodeToIr(node, createId)
  })
}

/** Canonicalize a Plate-shaped value through the typed codec boundary. */
export function canonicalizeForCodec(value: Value): Value {
  return documentIrToPlateValue(plateValueToDocumentIr(value))
}
