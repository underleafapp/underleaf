import { z } from "zod"
import { DOCUMENT_POLICY } from "@underleaf/contracts/config/policy"
import { documentIntegrityIssues } from "@underleaf/contracts/document-integrity"

export const CURRENT_DOCUMENT_VERSION = 2 as const
export const CURRENT_DOCUMENT_SCHEMA_REVISION = 2 as const

export const VARIABLE_SCHEMA = z.object({ key: z.string(), value: z.string() })
export type VariableDefinition = z.infer<typeof VARIABLE_SCHEMA>

export const PUBLISHING_SCHEMA = z.object({
  pageNumbers: z.boolean().optional(), pageNumberStart: z.number().int().optional(), pageNumberOffset: z.number().int().optional(),
  header: z.boolean().optional(), footer: z.boolean().optional(), margin: z.enum(["compact", "normal", "wide"]).optional(),
  paperSize: z.string().optional(), fontFamily: z.string().optional(), fontSize: z.number().positive().optional(),
  lineSpacing: z.number().positive().optional(), justify: z.boolean().optional(),
  headingNumbering: z.enum(["1", "1.1", "1.1.1", "I", "I.1", "a", "a.1"]).optional(),
  coverPage: z.record(z.string(), z.unknown()).optional(),
}).passthrough()
export type PublishingSettings = z.infer<typeof PUBLISHING_SCHEMA>

export const CANONICAL_ELEMENT_TYPES = [
  "p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "hr", "pagebreak", "code_block", "code_line", "code_syntax",
  "table", "tr", "td", "th", "table_row", "table_cell", "table_header_cell", "equation", "inline_equation", "callout", "toc",
  "img", "video", "audio", "file", "media_embed", "placeholder", "mermaid", "drawing", "barchart", "toggle", "column_group", "column",
  "footnoteDefinition", "footnoteReference", "footnoteInput", "footnote", "li", "lic", "a", "date",
] as const
export const ELEMENT_TYPE_SCHEMA = z.enum(CANONICAL_ELEMENT_TYPES)

const DRAWING_STROKE_SCHEMA = z.object({ id: z.number().finite(), pen: z.string().min(1), color: z.string().min(1), size: z.number().finite().positive(), opacity: z.number().finite().min(0).max(1), points: z.array(z.array(z.number().finite()).min(2).max(3)).min(1), erase: z.boolean().optional() }).passthrough()
const NODE_SPECIFIC_SCHEMAS: Record<string, z.ZodType<unknown>> = {
  drawing: z.object({ strokes: z.array(DRAWING_STROKE_SCHEMA), caption: z.string().optional() }).passthrough(),
  mermaid: z.object({ source: z.string(), theme: z.enum(["default", "neutral", "forest", "dark"]).optional(), caption: z.string().optional() }).passthrough(),
  barchart: z.object({ title: z.string().optional(), labels: z.array(z.string()), datasets: z.array(z.object({ label: z.string().optional(), data: z.array(z.number().finite()), color: z.string().optional() }).passthrough()), caption: z.string().optional() }).passthrough(),
  equation: z.object({ texExpression: z.string() }).passthrough(), inline_equation: z.object({ texExpression: z.string() }).passthrough(),
}

interface TreeItem { node: unknown; path: Array<string | number>; depth: number }
export interface TreeValidationIssue { message: string; path: Array<string | number> }

function firstTreeIssue(value: unknown): TreeValidationIssue | null {
  if (!Array.isArray(value)) return null
  const stack: TreeItem[] = value.map((node, index) => ({ node, depth: 0, path: [index] })).reverse()
  let count = 0
  while (stack.length) {
    const current = stack.pop()!
    count += 1
    if (count > DOCUMENT_POLICY.maxNodes) return { message: `Content exceeds the maximum of ${DOCUMENT_POLICY.maxNodes} nodes`, path: current.path }
    if (current.depth > DOCUMENT_POLICY.maxDepth) return { message: `Content exceeds the maximum nesting depth of ${DOCUMENT_POLICY.maxDepth}`, path: current.path }
    if (!current.node || typeof current.node !== "object") continue
    const children = (current.node as { children?: unknown }).children
    if (Array.isArray(children)) for (let index = children.length - 1; index >= 0; index -= 1) stack.push({ node: children[index], depth: current.depth + 1, path: [...current.path, "children", index] })
  }
  return null
}

function duplicateIds(value: unknown): Array<Array<string | number>> {
  if (!Array.isArray(value)) return []
  const stack: Array<{ node: unknown; path: Array<string | number> }> = value.map((node, index) => ({ node, path: [index] })).reverse()
  const seen = new Set<string>(); const duplicates: Array<Array<string | number>> = []
  while (stack.length) {
    const { node, path } = stack.pop()!
    if (!node || typeof node !== "object") continue
    const valueNode = node as { id?: unknown; children?: unknown }
    if (typeof valueNode.id === "string") { if (seen.has(valueNode.id)) duplicates.push([...path, "id"]); else seen.add(valueNode.id) }
    if (Array.isArray(valueNode.children)) for (let index = valueNode.children.length - 1; index >= 0; index -= 1) stack.push({ node: valueNode.children[index], path: [...path, "children", index] })
  }
  return duplicates
}

const PLATE_NODE_SCHEMA: z.ZodType<unknown> = z.lazy(() => z.union([
  z.object({ text: z.string() }).passthrough(),
  z.object({ id: z.string().min(1).optional(), type: ELEMENT_TYPE_SCHEMA, children: z.array(PLATE_NODE_SCHEMA) }).passthrough(),
]))

export const CONTENT_SCHEMA = z.preprocess((value, ctx) => {
  const integrity = documentIntegrityIssues(value)
  if (integrity.length) { for (const issue of integrity) ctx.addIssue({ code: z.ZodIssueCode.custom, ...issue }); return z.NEVER }
  const bounds = firstTreeIssue(value)
  if (bounds) { ctx.addIssue({ code: z.ZodIssueCode.custom, path: [], message: bounds.message }); return z.NEVER }
  return value
}, z.array(z.object({ id: z.string().min(1), type: ELEMENT_TYPE_SCHEMA, children: z.array(PLATE_NODE_SCHEMA) }).passthrough()).superRefine((nodes, ctx) => {
  for (const path of duplicateIds(nodes)) ctx.addIssue({ code: z.ZodIssueCode.custom, path, message: "Duplicate node id" })
  const stack: Array<{ node: unknown; path: Array<string | number> }> = nodes.map((node, index) => ({ node, path: [index] })).reverse()
  while (stack.length) {
    const current = stack.pop()!
    if (!current.node || typeof current.node !== "object") continue
    const node = current.node as { type?: unknown; children?: unknown }
    const schema = typeof node.type === "string" ? NODE_SPECIFIC_SCHEMAS[node.type] : undefined
    if (schema) { const result = schema.safeParse(current.node); if (!result.success) for (const issue of result.error.issues) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [...current.path, ...issue.path], message: issue.message }) }
    if (Array.isArray(node.children)) for (let index = node.children.length - 1; index >= 0; index -= 1) stack.push({ node: node.children[index], path: [...current.path, "children", index] })
  }
}))
export type DocumentContent = z.infer<typeof CONTENT_SCHEMA>

export const DOCUMENT_SNAPSHOT_DATA_SCHEMA = z.object({ content: CONTENT_SCHEMA, title: z.string().max(DOCUMENT_POLICY.maxTitleCharacters), publishing: PUBLISHING_SCHEMA, variables: z.array(VARIABLE_SCHEMA) }).superRefine((data, ctx) => {
  for (const issue of documentIntegrityIssues(data)) ctx.addIssue({ code: z.ZodIssueCode.custom, ...issue })
})
export const UNDERLEAF_DOCUMENT_SCHEMA = z.object({
  version: z.literal(CURRENT_DOCUMENT_VERSION), schemaRevision: z.literal(CURRENT_DOCUMENT_SCHEMA_REVISION), id: z.string().min(1),
  title: z.string().max(DOCUMENT_POLICY.maxTitleCharacters), content: CONTENT_SCHEMA, variables: z.array(VARIABLE_SCHEMA).default([]),
  publishing: PUBLISHING_SCHEMA.default({}), createdAt: z.string(), updatedAt: z.string(),
}).superRefine((document, ctx) => {
  for (const issue of documentIntegrityIssues(document)) ctx.addIssue({ code: z.ZodIssueCode.custom, ...issue })
})
export type UnderleafDocument = z.infer<typeof UNDERLEAF_DOCUMENT_SCHEMA>
