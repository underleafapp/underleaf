import { z } from "zod"
import modelConstants from "./model-constants.json"
import { DOCUMENT_POLICY } from "@underleaf/contracts/config/policy"
import { documentIntegrityIssues } from "@underleaf/contracts/document-integrity"
import { FRONT_MATTER_SCHEMA } from "./front-matter"
import { STYLE_OVERRIDES_SCHEMA, STYLE_REF_SCHEMA, THEME_ID_SCHEMA } from "./theme"
import { THEOREM_NODE_DATA_SCHEMA } from "./theorem"
import { ENTRY_NODE_DATA_SCHEMA } from "./entry"
import { BIBLIOGRAPHY_NODE_DATA_SCHEMA, CITE_NODE_DATA_SCHEMA, REF_NODE_DATA_SCHEMA } from "./references"

const SHAPE_COORD = z.number().finite().min(-50).max(300)
const SHAPE_PAIR = z.tuple([SHAPE_COORD, SHAPE_COORD])
const SHAPE_POINTS = z.array(SHAPE_PAIR).max(500)
const SHAPE_OFFSET = z.number().min(-200).max(200).optional()
const SHAPE_POINT = z.union([SHAPE_PAIR, z.string().trim().min(1).max(160), z.strictObject({
  ref: z.string().trim().min(1).max(128),
  anchor: z.string().trim().min(1).max(32).optional(),
  dx: SHAPE_OFFSET,
  dy: SHAPE_OFFSET,
})])
const SHAPE_COLOR = z.string().trim().min(1).max(64)
const SHAPE_COMMON = {
  id: z.string().trim().min(1).max(128).optional(),
  color: SHAPE_COLOR.optional(),
  weight: z.number().finite().min(0.5).max(20).optional(),
  dashed: z.boolean().optional(),
  fill: SHAPE_COLOR.optional(),
  label: z.string().max(200).optional(),
  labelSize: z.number().finite().min(1).max(20).optional(),
}
const SHAPE_EXTENT = z.number().finite().positive().max(200)
const DRAWING_SHAPES_SCHEMA = z.array(z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("line"), from: SHAPE_POINT, to: SHAPE_POINT, ...SHAPE_COMMON }).strict(),
  z.object({ kind: z.literal("arrow"), from: SHAPE_POINT, to: SHAPE_POINT, head: z.enum(["end", "start", "both"]).optional(), ...SHAPE_COMMON }).strict(),
  z.object({ kind: z.literal("rect"), at: SHAPE_POINT, size: z.tuple([SHAPE_EXTENT, SHAPE_EXTENT]), radius: z.number().finite().min(0).max(50).optional(), ...SHAPE_COMMON }).strict(),
  z.object({ kind: z.literal("ellipse"), center: SHAPE_POINT, radius: z.union([SHAPE_EXTENT, z.tuple([SHAPE_EXTENT, SHAPE_EXTENT])]), ...SHAPE_COMMON }).strict(),
  z.object({ kind: z.literal("polygon"), points: SHAPE_POINTS.min(3), ...SHAPE_COMMON }).strict(),
  z.object({ kind: z.literal("polyline"), points: SHAPE_POINTS.min(2), ...SHAPE_COMMON }).strict(),
  z.object({ kind: z.literal("curve"), points: SHAPE_POINTS.min(2), closed: z.boolean().optional(), ...SHAPE_COMMON }).strict(),
  z.object({ kind: z.literal("text"), at: SHAPE_POINT, text: z.string().min(1).max(500), size: z.number().finite().min(1).max(20).optional(), align: z.enum(["left", "center", "right"]).optional(), ...SHAPE_COMMON }).strict(),
])).max(500)

/** Runtime-neutral native V2 document schema and validation helpers. */
export const CURRENT_DOCUMENT_VERSION = 2 as const
export const CURRENT_DOCUMENT_SCHEMA_REVISION = 2 as const
export const MAX_CONTENT_NODE_COUNT = DOCUMENT_POLICY.maxNodes
export const MAX_CONTENT_DEPTH = DOCUMENT_POLICY.maxDepth

export const VARIABLE_SCHEMA = z.object({ key: z.string(), value: z.string() })
export type VariableDefinition = z.infer<typeof VARIABLE_SCHEMA>

export const PUBLISHING_SCHEMA = z.object({
  pageNumbers: z.boolean().optional(),
  pageNumberStart: z.number().int().optional(),
  pageNumberOffset: z.number().int().optional(),
  header: z.boolean().optional(),
  footer: z.boolean().optional(),
  /** Running header text; `{title}` and `{section}` (the current h1) are replaced. Defaults to `{title}`. */
  headerText: z.string().max(120).optional(),
  /** Also show the current top-level section name at the right of the running header. */
  headerSection: z.boolean().optional(),
  /** Text at the left of the footer, e.g. "Confidential". */
  footerText: z.string().max(120).optional(),
  /** Diagonal watermark on every page, e.g. "DRAFT" or "CONFIDENTIAL" (up to 24 characters). */
  watermark: z.string().max(24).optional(),
  /** The cover page runs to the paper edge on a solid color (`coverBackground`, default near-black). */
  coverFullBleed: z.boolean().optional(),
  coverBackground: z.string().optional(),
  margin: z.enum(["compact", "normal", "wide"]).optional(),
  paperSize: z.string().optional(),
  fontSize: z.number().positive().optional(),
  lineSpacing: z.number().positive().optional(),
  justify: z.boolean().optional(),
  headingNumbering: z.enum(["1", "1.1", "1.1.1", "I", "I.1", "a", "a.1"]).optional(),
  /** Display equations are numbered (1), (2), … unless this is false. */
  equationNumbering: z.boolean().optional(),
  coverPage: z.record(z.string(), z.unknown()).optional(),
  /** Body columns; two-column pages float the front matter across both. */
  columns: z.union([z.literal(1), z.literal(2)]).optional(),
  /** The most pages the document may print on: agent writes tighten margins, size and spacing to fit. */
  maxPages: z.number().int().min(1).max(999).optional(),
  /** Every h1 starts a new page, thesis style. */
  chapterBreaks: z.boolean().optional(),
  /** Title block, authors, abstract and keywords printed at the start of the body. */
  frontMatter: FRONT_MATTER_SCHEMA.optional(),
  /** Curated look (theme.ts): fonts, colors, page surface, spacing. */
  theme: THEME_ID_SCHEMA.optional(),
  /** Design-token overrides on top of the theme. The only styling there is: no raw CSS. */
  style: STYLE_OVERRIDES_SCHEMA.optional(),
  /** The style (style.ts) these settings were applied from; the values themselves are stored above. */
  styleRef: STYLE_REF_SCHEMA.optional(),
}).passthrough()
export type PublishingSettings = z.infer<typeof PUBLISHING_SCHEMA>

export type ElementType =
  | "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "blockquote" | "hr" | "pagebreak"
  | "code_block" | "code_line" | "code_syntax" | "table" | "tr" | "td" | "th"
  | "table_row" | "table_cell" | "table_header_cell" | "equation" | "inline_equation"
  | "callout" | "toc" | "img" | "video" | "audio" | "file" | "media_embed" | "placeholder"
  | "mermaid" | "drawing" | "barchart" | "plot" | "terminal" | "toggle" | "column_group" | "column"
  | "footnoteDefinition" | "footnoteReference" | "footnoteInput" | "footnote" | "li" | "lic" | "a" | "date"
  | "ref" | "cite" | "bibliography" | "theorem" | "entry"
export const CANONICAL_ELEMENT_TYPES = modelConstants.elementTypes as unknown as readonly [ElementType, ...ElementType[]]
export const ELEMENT_TYPE_SCHEMA = z.enum(CANONICAL_ELEMENT_TYPES)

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
  boardHeight: z.number().int().min(80).max(2400).optional(),
  /** Shape coordinates use eight board units per grid unit. */
  shapes: DRAWING_SHAPES_SCHEMA.optional(),
  caption: z.string().optional(),
}).passthrough()

export const MERMAID_NODE_DATA_SCHEMA = z.object({
  source: z.string(),
  theme: z.enum(["default", "neutral", "forest", "dark"]).optional(),
  caption: z.string().optional(),
  /** Pixels, or a share of the text column such as "60%". */
  width: z.union([z.number().finite().positive(), z.string().trim().min(1).max(128)]).optional(),
  align: z.enum(["center", "left", "right", "justify", "start", "end"]).optional(),
}).passthrough()

/** A terminal screenshot drawn from text: commands, output and ANSI colors (`terminal-svg.ts`). */
export const TERMINAL_NODE_DATA_SCHEMA = z.object({
  source: z.string().max(100_000),
  title: z.string().max(200).optional(),
  theme: z.enum(["dark", "light"]).optional(),
  chrome: z.enum(["mac", "plain", "none"]).optional(),
  caption: z.string().optional(),
  /** Pixels, or a share of the text column such as "60%". */
  width: z.union([z.number().finite().positive(), z.string().trim().min(1).max(128)]).optional(),
  align: z.enum(["center", "left", "right", "justify", "start", "end"]).optional(),
}).passthrough()

/** Every chart kind. The node type stays `barchart` so stored documents keep loading. */
export type ChartType = "bar" | "horizontalBar" | "stackedBar" | "stackedHorizontalBar" | "line" | "area" | "scatter" | "pie" | "donut"
export const CHART_TYPES = modelConstants.chartTypes as unknown as readonly [ChartType, ...ChartType[]]
export const CHART_TYPE_SCHEMA = z.enum(CHART_TYPES)
const CHART_POINT_SCHEMA = z.union([
  z.tuple([z.number().finite(), z.number().finite()]),
  z.object({ x: z.number().finite(), y: z.number().finite() }),
])

export const BARCHART_NODE_DATA_SCHEMA = z.object({
  chartType: CHART_TYPE_SCHEMA.optional(),
  title: z.string().optional(),
  labels: z.array(z.string()),
  datasets: z.array(z.object({
    label: z.string().optional(),
    data: z.array(z.number().finite()),
    color: z.string().optional(),
    /** Scatter only: [x, y] pairs. */
    points: z.array(CHART_POINT_SCHEMA).optional(),
    /** Pie/donut only: one color per slice. */
    colors: z.array(z.string()).optional(),
  }).passthrough()),
  caption: z.string().optional(),
}).passthrough()

/** One curve on a graph: y as a function of x, written like `x^2 - 2x` or `sin(x)`. */
export const PLOT_FUNCTION_SCHEMA = z.object({
  expression: z.string().max(500),
  label: z.string().optional(),
  color: z.string().optional(),
}).passthrough()

/** A graph that plots functions of x over a range. Missing y bounds fit the curves. */
export const PLOT_NODE_DATA_SCHEMA = z.object({
  functions: z.array(PLOT_FUNCTION_SCHEMA),
  xMin: z.number().finite().optional(),
  xMax: z.number().finite().optional(),
  yMin: z.number().finite().optional(),
  yMax: z.number().finite().optional(),
  title: z.string().optional(),
  caption: z.string().optional(),
}).passthrough()

export const EQUATION_NODE_DATA_SCHEMA = z.object({ texExpression: z.string() }).passthrough()

export const CUSTOM_NODE_DATA_SCHEMAS: Record<string, z.ZodType<unknown>> = {
  drawing: DRAWING_NODE_DATA_SCHEMA,
  mermaid: MERMAID_NODE_DATA_SCHEMA,
  barchart: BARCHART_NODE_DATA_SCHEMA,
  plot: PLOT_NODE_DATA_SCHEMA,
  terminal: TERMINAL_NODE_DATA_SCHEMA,
}

export const NODE_SPECIFIC_SCHEMAS: Record<string, z.ZodType<unknown>> = {
  ...CUSTOM_NODE_DATA_SCHEMAS,
  equation: EQUATION_NODE_DATA_SCHEMA,
  inline_equation: EQUATION_NODE_DATA_SCHEMA,
  ref: REF_NODE_DATA_SCHEMA,
  cite: CITE_NODE_DATA_SCHEMA,
  bibliography: BIBLIOGRAPHY_NODE_DATA_SCHEMA,
  theorem: THEOREM_NODE_DATA_SCHEMA,
  entry: ENTRY_NODE_DATA_SCHEMA,
}

interface PathNode {
  node: unknown
  path: Array<string | number>
}

export interface TreeValidationIssue {
  message: string
  path: Array<string | number>
}

export function findTreeBoundsIssue(
  value: unknown,
  limits: { maxNodes?: number; maxDepth?: number } = {},
): TreeValidationIssue | null {
  if (!Array.isArray(value)) return null
  const maxNodes = limits.maxNodes ?? MAX_CONTENT_NODE_COUNT
  const maxDepth = limits.maxDepth ?? MAX_CONTENT_DEPTH
  const pending: Array<PathNode & { depth: number }> = value.map((node, index) => ({ node, depth: 0, path: [index] })).reverse()
  let count = 0
  while (pending.length > 0) {
    const current = pending.pop()
    if (!current) continue
    count += 1
    if (count > maxNodes) return { message: `Content exceeds the maximum of ${maxNodes} nodes`, path: current.path }
    if (current.depth > maxDepth) return { message: `Content exceeds the maximum nesting depth of ${maxDepth}`, path: current.path }
    if (!current.node || typeof current.node !== "object") continue
    const children = (current.node as { children?: unknown }).children
    if (!Array.isArray(children)) continue
    for (let index = children.length - 1; index >= 0; index -= 1) {
      pending.push({ node: children[index], depth: current.depth + 1, path: [...current.path, "children", index] })
    }
  }
  return null
}

export interface IdentityValidationIssue {
  id: string
  path: Array<string | number>
}

export function findDuplicateNodeIds(value: unknown): IdentityValidationIssue[] {
  if (!Array.isArray(value)) return []
  const pending: PathNode[] = value.map((node, index) => ({ node, path: [index] })).reverse()
  const seen = new Map<string, Array<string | number>>()
  const duplicates: IdentityValidationIssue[] = []
  while (pending.length > 0) {
    const current = pending.pop()
    if (!current?.node || typeof current.node !== "object") continue
    const node = current.node as { id?: unknown; children?: unknown }
    if (typeof node.id === "string") {
      if (seen.has(node.id)) duplicates.push({ id: node.id, path: [...current.path, "id"] })
      else seen.set(node.id, current.path)
    }
    if (Array.isArray(node.children)) {
      for (let index = node.children.length - 1; index >= 0; index -= 1) {
        pending.push({ node: node.children[index], path: [...current.path, "children", index] })
      }
    }
  }
  return duplicates
}

export interface NodeSchemaIssue {
  path: Array<string | number>
  message: string
}

export function findNodeSchemaIssues(value: unknown): NodeSchemaIssue[] {
  if (!Array.isArray(value)) return []
  const pending: PathNode[] = value.map((node, index) => ({ node, path: [index] })).reverse()
  const issues: NodeSchemaIssue[] = []
  while (pending.length > 0) {
    const current = pending.pop()
    if (!current?.node || typeof current.node !== "object") continue
    const node = current.node as { type?: unknown; children?: unknown; texExpression?: unknown }
    if ((node.type === "equation" || node.type === "inline_equation") && typeof node.texExpression !== "string") {
      issues.push({ path: [...current.path, "texExpression"], message: "Equation nodes require a string texExpression" })
    }
    const schema = typeof node.type === "string" ? NODE_SPECIFIC_SCHEMAS[node.type] : undefined
    if (schema && node.type !== "equation" && node.type !== "inline_equation") {
      const result = schema.safeParse(current.node)
      if (!result.success) {
        for (const issue of result.error.issues) {
          const issuePath = issue.path.map((part) => typeof part === "symbol" ? String(part) : part)
          issues.push({ path: [...current.path, ...issuePath], message: issue.message })
        }
      }
    }
    if (Array.isArray(node.children)) {
      for (let index = node.children.length - 1; index >= 0; index -= 1) {
        pending.push({ node: node.children[index], path: [...current.path, "children", index] })
      }
    }
  }
  return issues
}

export const PLATE_NODE_SCHEMA: z.ZodType<unknown> = z.lazy(() => z.union([
  z.object({ text: z.string() }).passthrough(),
  z.object({ id: z.string().min(1).optional(), type: ELEMENT_TYPE_SCHEMA, children: z.array(PLATE_NODE_SCHEMA) }).passthrough(),
]))

export const CONTENT_ELEMENT_SCHEMA = z.object({
  id: z.string().min(1),
  type: ELEMENT_TYPE_SCHEMA,
  children: z.array(PLATE_NODE_SCHEMA),
}).passthrough()

export const CONTENT_SCHEMA = z.preprocess((value, context) => {
  const integrityIssues = documentIntegrityIssues(value)
  if (integrityIssues.length > 0) {
    for (const issue of integrityIssues) context.addIssue({ code: z.ZodIssueCode.custom, ...issue })
    return z.NEVER
  }
  const bounds = findTreeBoundsIssue(value)
  if (bounds) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: [], message: bounds.message })
    return z.NEVER
  }
  return value
}, z.array(CONTENT_ELEMENT_SCHEMA).superRefine((nodes, context) => {
  for (const duplicate of findDuplicateNodeIds(nodes)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: duplicate.path, message: "Duplicate node id" })
  }
  for (const issue of findNodeSchemaIssues(nodes)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: issue.path, message: issue.message })
  }
}))
export type DocumentContent = z.infer<typeof CONTENT_SCHEMA>

export const DOCUMENT_SNAPSHOT_DATA_SCHEMA = z.object({
  content: CONTENT_SCHEMA,
  title: z.string().max(DOCUMENT_POLICY.maxTitleCharacters),
  publishing: PUBLISHING_SCHEMA,
  variables: z.array(VARIABLE_SCHEMA),
}).superRefine((data, context) => {
  for (const issue of documentIntegrityIssues(data)) context.addIssue({ code: z.ZodIssueCode.custom, ...issue })
})

export const UNDERLEAF_DOCUMENT_SCHEMA = z.object({
  version: z.literal(CURRENT_DOCUMENT_VERSION),
  schemaRevision: z.literal(CURRENT_DOCUMENT_SCHEMA_REVISION),
  id: z.string().min(1),
  title: z.string().max(DOCUMENT_POLICY.maxTitleCharacters),
  content: CONTENT_SCHEMA,
  variables: z.array(VARIABLE_SCHEMA).default([]),
  publishing: PUBLISHING_SCHEMA.default({}),
  createdAt: z.string(),
  updatedAt: z.string(),
}).superRefine((document, context) => {
  for (const issue of documentIntegrityIssues(document)) context.addIssue({ code: z.ZodIssueCode.custom, ...issue })
})
export type UnderleafDocument = z.infer<typeof UNDERLEAF_DOCUMENT_SCHEMA>

export function createEmptyContent(initialId = "initial-p") {
  return [{ id: initialId, type: "p" as const, children: [{ text: "" }] }]
}

export function toIsoTimestamp(): string {
  return new Date().toISOString()
}
