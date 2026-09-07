import { z } from "zod"
import type { Value } from "platejs"
import { CURRENT_DOCUMENT_SCHEMA_REVISION } from "./migration"

/**
 * UnderleafDocument V2 — canonical document format.
 *
 * `content` is literally the Plate editor value (`editor.children`). There is
 * Plate owns the document; Underleaf owns metadata, publishing and storage.
 *
 * Zod here validates the persistence boundary only: document shape, top-level
 * element identity (every block must carry a stable `id`), variables and
 * publishing. Plate plugins/normalization enforce editor-level invariants.
 */
export const CURRENT_DOCUMENT_VERSION = 2 as const
export { CURRENT_DOCUMENT_SCHEMA_REVISION }

export const VARIABLE_SCHEMA = z.object({
  key: z.string(),
  value: z.string(),
})

export type VariableDefinition = z.infer<typeof VARIABLE_SCHEMA>

export const PUBLISHING_SCHEMA = z
  .object({
    pageNumbers: z.boolean().optional(),
    pageNumberStart: z.number().int().optional(),
    pageNumberOffset: z.number().int().optional(),
    header: z.boolean().optional(),
    footer: z.boolean().optional(),
    margin: z.enum(["compact", "normal", "wide"]).optional(),
    paperSize: z.string().optional(),
    fontFamily: z.string().optional(),
    fontSize: z.number().positive().optional(),
    lineSpacing: z.number().positive().optional(),
    justify: z.boolean().optional(),
    headingNumbering: z.enum(["1", "1.1", "1.1.1", "I", "I.1", "a", "a.1"]).optional(),
    coverPage: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough()

export type PublishingSettings = z.infer<typeof PUBLISHING_SCHEMA>

/** Plate persistence nodes are recursively checked at the storage boundary.
 * Plugin-specific fields remain open, but malformed descendants and duplicate
 * identities must never be written as a document that cannot be reopened. */
/** Canonical persisted element vocabulary. Aliases are upgraded by the
 * migration boundary before this schema is applied. */
export const CANONICAL_ELEMENT_TYPES = [
  "p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "hr", "pagebreak",
  "code_block", "code_line", "code_syntax", "table", "tr", "td", "th", "table_row", "table_cell", "table_header_cell",
  "equation", "inline_equation", "callout", "toc", "img", "video", "audio", "file", "media_embed", "placeholder",
  "mermaid", "drawing", "barchart", "toggle", "column_group", "column", "footnoteDefinition", "footnoteReference", "footnoteInput", "footnote",
  "li", "lic", "a", "date",
] as const

const ELEMENT_TYPE_SCHEMA = z.enum(CANONICAL_ELEMENT_TYPES)

/** Persisted, editable data contracts for the three product-owned blocks. */
export const DRAWING_STROKE_SCHEMA = z.object({
  id: z.number().finite(),
  pen: z.string().min(1),
  color: z.string().min(1),
  size: z.number().finite().positive(),
  opacity: z.number().finite().min(0).max(1),
  points: z.array(z.array(z.number().finite()).min(2).max(3)).min(1),
  erase: z.boolean().optional(),
}).passthrough()

export const DRAWING_NODE_DATA_SCHEMA = z.object({
  strokes: z.array(DRAWING_STROKE_SCHEMA),
  caption: z.string().optional(),
}).passthrough()

export const MERMAID_NODE_DATA_SCHEMA = z.object({
  source: z.string(),
  theme: z.enum(["default", "neutral", "forest", "dark"]).optional(),
  caption: z.string().optional(),
}).passthrough()

export const BARCHART_NODE_DATA_SCHEMA = z.object({
  title: z.string().optional(),
  labels: z.array(z.string()),
  datasets: z.array(z.object({
    label: z.string().optional(),
    data: z.array(z.number().finite()),
    color: z.string().optional(),
  }).passthrough()),
  caption: z.string().optional(),
}).passthrough()

const CUSTOM_NODE_DATA_SCHEMAS: Partial<Record<(typeof CANONICAL_ELEMENT_TYPES)[number], z.ZodType<unknown>>> = {
  drawing: DRAWING_NODE_DATA_SCHEMA,
  mermaid: MERMAID_NODE_DATA_SCHEMA,
  barchart: BARCHART_NODE_DATA_SCHEMA,
}

const PLATE_NODE_SCHEMA: z.ZodType<unknown> = z.lazy(() => z.union([
  z.object({ text: z.string() }).passthrough(),
  z.object({
    id: z.string().min(1).optional(),
    type: ELEMENT_TYPE_SCHEMA,
    children: z.array(PLATE_NODE_SCHEMA),
  }).passthrough(),
]))

/** Structural limits keep hostile JSON from exhausting the recursive Zod and
 * export walkers before document-level byte limits have a chance to run. */
export const MAX_CONTENT_NODE_COUNT = 10_000
export const MAX_CONTENT_DEPTH = 100

function validateContentBounds(value: unknown, ctx: z.RefinementCtx): boolean {
  if (!Array.isArray(value)) return true
  const pending: Array<{ node: unknown; depth: number }> = value.map((node) => ({ node, depth: 0 }))
  let count = 0
  while (pending.length > 0) {
    const current = pending.pop()!
    count += 1
    if (count > MAX_CONTENT_NODE_COUNT) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Content exceeds the maximum of ${MAX_CONTENT_NODE_COUNT} nodes` })
      return false
    }
    if (current.depth > MAX_CONTENT_DEPTH) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Content exceeds the maximum nesting depth of ${MAX_CONTENT_DEPTH}` })
      return false
    }
    if (!current.node || typeof current.node !== "object") continue
    const children = (current.node as { children?: unknown }).children
    if (!Array.isArray(children)) continue
    for (const child of children) pending.push({ node: child, depth: current.depth + 1 })
  }
  return true
}

export const CONTENT_ELEMENT_SCHEMA = z.object({
  id: z.string().min(1),
  type: ELEMENT_TYPE_SCHEMA,
  children: z.array(PLATE_NODE_SCHEMA),
}).passthrough()

export const CONTENT_SCHEMA = z.preprocess(
  (value, ctx) => {
    return validateContentBounds(value, ctx) ? value : z.NEVER
  },
  z.array(CONTENT_ELEMENT_SCHEMA).superRefine((nodes, ctx) => {
  const ids = new Set<string>()
  const visit = (value: unknown, path: Array<string | number>) => {
    if (!value || typeof value !== "object") return
    const node = value as { id?: unknown; children?: unknown }
    const type = typeof (value as { type?: unknown }).type === "string"
      ? (value as { type: string }).type
      : null
    if ((type === "equation" || type === "inline_equation") && typeof (value as { texExpression?: unknown }).texExpression !== "string") {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [...path, "texExpression"], message: "Equation nodes require a string texExpression" })
    }
    const customSchema = type ? CUSTOM_NODE_DATA_SCHEMAS[type as keyof typeof CUSTOM_NODE_DATA_SCHEMAS] : undefined
    if (customSchema) {
      const result = customSchema.safeParse(value)
      if (!result.success) {
        for (const issue of result.error.issues) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: [...path, ...issue.path], message: issue.message })
        }
      }
    }
    if (typeof node.id === "string") {
      if (ids.has(node.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [...path, "id"], message: "Duplicate node id" })
      }
      ids.add(node.id)
    }
    if (Array.isArray(node.children)) {
      node.children.forEach((child, index) => visit(child, [...path, "children", index]))
    }
  }
  nodes.forEach((node, index) => visit(node, [index]))
  }),
)

export type DocumentContent = z.infer<typeof CONTENT_SCHEMA>

export const DOCUMENT_SNAPSHOT_DATA_SCHEMA = z.object({
  content: CONTENT_SCHEMA,
  title: z.string().max(500),
  publishing: PUBLISHING_SCHEMA,
  variables: z.array(VARIABLE_SCHEMA),
})

export const UNDERLEAF_DOCUMENT_SCHEMA = z.object({
  version: z.literal(CURRENT_DOCUMENT_VERSION),
  schemaRevision: z.literal(CURRENT_DOCUMENT_SCHEMA_REVISION),
  id: z.string().min(1),
  title: z.string().max(500),
  content: CONTENT_SCHEMA,
  folderId: z.string().nullable().optional(),
  variables: z.array(VARIABLE_SCHEMA).default([]),
  publishing: PUBLISHING_SCHEMA.default({}),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export type UnderleafDocument = z.infer<typeof UNDERLEAF_DOCUMENT_SCHEMA>

/** Fresh empty Plate value for new documents. Id is assigned here so the
 * first save already satisfies the id contract before the editor mounts. */
export function createEmptyContent(initialId = "initial-p"): Value {
  return [{ id: initialId, type: "p", children: [{ text: "" }] }]
}

export function toIsoTimestamp(): string {
  return new Date().toISOString()
}
