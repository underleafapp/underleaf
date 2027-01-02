import type { Value } from "platejs"

import {
  documentNodeText,
  firstNodeString,
  isNodeRecord,
  nodeChildren,
  nodeId,
  nodeType,
} from "./node-utils"

type Rec = Record<string, unknown>

/** JSON values are the only node metadata allowed to cross a codec seam. */
function asJsonValue(value: unknown): unknown {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined
  if (value === null || typeof value === "string" || typeof value === "boolean") return value
  if (Array.isArray(value)) {
    const items = value.map(asJsonValue)
    return items.includes(undefined) ? undefined : items
  }
  if (!isNodeRecord(value) || (typeof Blob !== "undefined" && value instanceof Blob)) return undefined
  return jsonAttributes(value, [])
}

/** The node's own JSON properties, without the `excluded` ones. */
function jsonAttributes(node: Rec, excluded: readonly string[]): Rec {
  return Object.fromEntries(Object.entries(node)
    .filter(([key]) => !excluded.includes(key))
    .map(([key, value]) => [key, asJsonValue(value)] as const)
    .filter(([, value]) => value !== undefined))
}

const emptyText = () => [{ text: "" }]
const orEmpty = (children: Rec[]) => (children.length > 0 ? children : emptyText())

function canonicalChildren(node: Rec): Rec[] {
  if (!Array.isArray(node.children)) return emptyText()
  return nodeChildren(node).map((child) => {
    if (!isNodeRecord(child)) return { text: String(child ?? "") }
    if (nodeType(child) && Array.isArray(child.children)) return canonicalNode(child)
    return { text: typeof child.text === "string" ? child.text : "", ...jsonAttributes(child, ["text"]) }
  })
}

const INLINE_TYPES = new Set(["inline_equation", "a", "date", "footnoteReference", "footnoteInput", "ref", "cite"])

/** A quote holds blocks: each run of inline content becomes a paragraph. */
function quoteBlocks(children: Rec[], quoteId: string): Rec[] {
  const blocks: Rec[] = []
  let inline: Rec[] = []
  let paragraphs = 0
  const flushInline = () => {
    if (inline.length === 0) return
    blocks.push({ id: `${quoteId}-text${paragraphs === 0 ? "" : `-${paragraphs}`}`, type: "p", children: inline })
    paragraphs += 1
    inline = []
  }
  for (const child of children) {
    if (!nodeType(child) || !Array.isArray(child.children) || INLINE_TYPES.has(nodeType(child))) inline.push(child)
    else {
      flushInline()
      blocks.push(child)
    }
  }
  flushInline()
  return blocks.length > 0 ? blocks : [{ id: `${quoteId}-text`, type: "p", children: emptyText() }]
}

/** Rows and cells keep their own properties (IDs, merges, fills) and are not given new IDs. */
function canonicalRows(table: Rec): Rec[] {
  return nodeChildren(table).filter(isNodeRecord).map((row) => ({
    ...jsonAttributes(row, ["type", "children"]),
    type: nodeType(row, "tr"),
    children: nodeChildren(row).map((cell) => {
      const record: Rec = isNodeRecord(cell) ? cell : { type: "td", children: [{ text: String(cell ?? "") }] }
      return { ...jsonAttributes(record, ["type", "children"]), type: nodeType(record, "td"), children: orEmpty(canonicalChildren(record)) }
    }),
  }))
}

function canonicalNode(node: Rec): Rec {
  const id = nodeId(node) ?? globalThis.crypto.randomUUID()
  const type = nodeType(node, "p")
  const element = (properties: Rec, excluded: readonly string[] = []): Rec =>
    ({ ...jsonAttributes(node, ["id", "type", "children", ...excluded]), type, ...properties, id })
  const children = () => orEmpty(canonicalChildren(node))

  switch (type) {
    case "p":
      // A list item without a level sits at the first one.
      return typeof node.listStyleType === "string" && node.listStyleType
        ? element({ listStyleType: node.listStyleType, indent: typeof node.indent === "number" ? node.indent : 1, children: children() }, ["listStyleType", "indent"])
        : element({ children: children() })
    case "blockquote":
      return element({ children: quoteBlocks(canonicalChildren(node), id) })
    case "code_block": {
      const lines = canonicalChildren(node)
      return element({
        // No language means "detect it"; an unlabeled fence or DOCX code paragraph has none.
        ...(typeof node.lang === "string" && node.lang ? { lang: node.lang } : {}),
        children: lines.length ? lines : [{ type: "code_line", children: emptyText() }],
      }, ["lang"])
    }
    case "equation":
    case "inline_equation":
      return element({ texExpression: typeof node.texExpression === "string" ? node.texExpression : "", children: emptyText() }, ["texExpression"])
    case "table":
      return element({ children: canonicalRows(node) })
    case "img": {
      const uri = firstNodeString(node, ["url", "imageUrl", "preview"])
      const caption = Array.isArray(node.caption) ? asJsonValue(node.caption) : undefined
      const captionText = node.caption === undefined ? "" : documentNodeText(node.caption)
      return element({
        ...(uri ? { url: uri, preview: uri } : {}),
        ...(node.file !== undefined ? { file: node.file } : {}),
        ...(typeof node.preview === "string" ? { preview: node.preview } : {}),
        ...(caption !== undefined ? { caption } : captionText ? { caption: [{ text: captionText }] } : {}),
        children: emptyText(),
      }, ["url", "imageUrl", "preview", "file", "caption"])
    }
    case "hr":
    case "pagebreak":
      return element({ children: emptyText() })
    default:
      return element({ children: children() })
  }
}

/** The canonical Plate shape the HTML codec writes and reads. */
export function canonicalizeForCodec(value: Value): Value {
  if (!Array.isArray(value)) return [] as Value
  return value.map((node) => isNodeRecord(node)
    ? canonicalNode(node)
    : { type: "p", children: [{ text: String(node ?? "") }], id: globalThis.crypto.randomUUID() }) as Value
}
