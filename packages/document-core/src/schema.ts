import { z } from "zod"
import { DRAWING_SHAPE_EXAMPLE, DRAWING_SHAPES_SCHEMA } from "./drawing-shapes"
import { DOCUMENT_POLICY } from "@underleaf/contracts/config/policy"
import { documentIntegrityIssues } from "@underleaf/contracts/document-integrity"
import { FRONT_MATTER_SCHEMA } from "./front-matter"
import { STYLE_OVERRIDES_SCHEMA, STYLE_REF_SCHEMA, THEME_ID_SCHEMA } from "./theme"
import { THEOREM_KINDS, THEOREM_NODE_DATA_SCHEMA } from "./theorem"
import { ENTRY_FIELD_SCHEMAS, ENTRY_KIND_DEFINITIONS, ENTRY_NODE_DATA_SCHEMA } from "./entry"
import { BIBLIOGRAPHY_NODE_DATA_SCHEMA, CITE_NODE_DATA_SCHEMA, REF_NODE_DATA_SCHEMA } from "./references"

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
  fontFamily: z.string().optional(),
  fontSize: z.number().positive().optional(),
  lineSpacing: z.number().positive().optional(),
  justify: z.boolean().optional(),
  headingNumbering: z.enum(["1", "1.1", "1.1.1", "I", "I.1", "a", "a.1"]).optional(),
  /** Display equations are numbered (1), (2), … unless this is false. */
  equationNumbering: z.boolean().optional(),
  coverPage: z.record(z.string(), z.unknown()).optional(),
  /** Body columns; two-column pages float the front matter across both. */
  columns: z.union([z.literal(1), z.literal(2)]).optional(),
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

export const CANONICAL_ELEMENT_TYPES = [
  "p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "hr", "pagebreak",
  "code_block", "code_line", "code_syntax", "table", "tr", "td", "th",
  "table_row", "table_cell", "table_header_cell", "equation", "inline_equation",
  "callout", "toc", "img", "video", "audio", "file", "media_embed", "placeholder",
  "mermaid", "drawing", "barchart", "plot", "toggle", "column_group", "column",
  "footnoteDefinition", "footnoteReference", "footnoteInput", "footnote", "li", "lic", "a", "date",
  "ref", "cite", "bibliography", "theorem", "entry",
] as const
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
  /** Agent-authored shapes on a 100 × 75 grid; their strokes are compiled from them. */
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

/** Every chart kind. The node type stays `barchart` so stored documents keep loading. */
export const CHART_TYPES = ["bar", "horizontalBar", "stackedBar", "stackedHorizontalBar", "line", "area", "scatter", "pie", "donut"] as const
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

const PROPERTY_ALIGN_SCHEMA = z.enum(["left", "right", "center", "justify", "start", "end"])
const PROPERTY_POSITIVE_NUMBER_SCHEMA = z.number().finite().positive()
const PROPERTY_SHORT_STRING_SCHEMA = z.string().max(4096)
const PROPERTY_WIDTH_SCHEMA = z.union([PROPERTY_POSITIVE_NUMBER_SCHEMA, z.string().trim().min(1).max(128)])
const PROPERTY_CROP_SCHEMA = z.object({
  x: z.number().finite().min(0),
  y: z.number().finite().min(0),
  width: PROPERTY_POSITIVE_NUMBER_SCHEMA,
  height: PROPERTY_POSITIVE_NUMBER_SCHEMA,
}).strict()
const PROPERTY_CAPTION_SCHEMA = z.union([z.string(), z.array(z.unknown())])

/** Field schemas used by both native operation validation and agent discovery. */
export const NATIVE_ELEMENT_EDITABLE_PROPERTY_SCHEMAS: Readonly<Record<string, Readonly<Record<string, z.ZodType>>>> = Object.freeze({
  p: { align: PROPERTY_ALIGN_SCHEMA, indent: z.number().int().min(0).max(100), listStyleType: PROPERTY_SHORT_STRING_SCHEMA, listStart: z.number().int().positive(), listRestart: z.number().int().positive(), checked: z.boolean(), fontFamily: PROPERTY_SHORT_STRING_SCHEMA, fontSize: PROPERTY_POSITIVE_NUMBER_SCHEMA, lineSpacing: PROPERTY_POSITIVE_NUMBER_SCHEMA },
  h1: { align: PROPERTY_ALIGN_SCHEMA, fontFamily: PROPERTY_SHORT_STRING_SCHEMA, fontSize: PROPERTY_POSITIVE_NUMBER_SCHEMA, lineSpacing: PROPERTY_POSITIVE_NUMBER_SCHEMA },
  h2: { align: PROPERTY_ALIGN_SCHEMA, fontFamily: PROPERTY_SHORT_STRING_SCHEMA, fontSize: PROPERTY_POSITIVE_NUMBER_SCHEMA, lineSpacing: PROPERTY_POSITIVE_NUMBER_SCHEMA },
  h3: { align: PROPERTY_ALIGN_SCHEMA, fontFamily: PROPERTY_SHORT_STRING_SCHEMA, fontSize: PROPERTY_POSITIVE_NUMBER_SCHEMA, lineSpacing: PROPERTY_POSITIVE_NUMBER_SCHEMA },
  h4: { align: PROPERTY_ALIGN_SCHEMA, fontFamily: PROPERTY_SHORT_STRING_SCHEMA, fontSize: PROPERTY_POSITIVE_NUMBER_SCHEMA, lineSpacing: PROPERTY_POSITIVE_NUMBER_SCHEMA },
  h5: { align: PROPERTY_ALIGN_SCHEMA, fontFamily: PROPERTY_SHORT_STRING_SCHEMA, fontSize: PROPERTY_POSITIVE_NUMBER_SCHEMA, lineSpacing: PROPERTY_POSITIVE_NUMBER_SCHEMA },
  h6: { align: PROPERTY_ALIGN_SCHEMA, fontFamily: PROPERTY_SHORT_STRING_SCHEMA, fontSize: PROPERTY_POSITIVE_NUMBER_SCHEMA, lineSpacing: PROPERTY_POSITIVE_NUMBER_SCHEMA },
  blockquote: { align: PROPERTY_ALIGN_SCHEMA, fontFamily: PROPERTY_SHORT_STRING_SCHEMA, fontSize: PROPERTY_POSITIVE_NUMBER_SCHEMA },
  li: { checked: z.boolean(), indent: z.number().int().min(0).max(100), listStyleType: PROPERTY_SHORT_STRING_SCHEMA, listStart: z.number().int().positive(), listRestart: z.number().int().positive() },
  lic: { checked: z.boolean(), indent: z.number().int().min(0).max(100), listStyleType: PROPERTY_SHORT_STRING_SCHEMA, listStart: z.number().int().positive(), listRestart: z.number().int().positive() },
  a: { url: PROPERTY_SHORT_STRING_SCHEMA, href: PROPERTY_SHORT_STRING_SCHEMA, target: z.enum(["_self", "_blank"]), title: PROPERTY_SHORT_STRING_SCHEMA },
  table: { caption: PROPERTY_CAPTION_SCHEMA, columnWidths: z.array(z.union([z.string(), z.number()])), align: PROPERTY_ALIGN_SCHEMA },
  tr: { align: PROPERTY_ALIGN_SCHEMA },
  table_row: { align: PROPERTY_ALIGN_SCHEMA },
  td: { align: PROPERTY_ALIGN_SCHEMA, verticalAlign: z.enum(["top", "middle", "bottom"]), colSpan: z.number().int().positive(), rowSpan: z.number().int().positive() },
  th: { align: PROPERTY_ALIGN_SCHEMA, verticalAlign: z.enum(["top", "middle", "bottom"]), colSpan: z.number().int().positive(), rowSpan: z.number().int().positive() },
  table_cell: { align: PROPERTY_ALIGN_SCHEMA, verticalAlign: z.enum(["top", "middle", "bottom"]), colSpan: z.number().int().positive(), rowSpan: z.number().int().positive() },
  table_header_cell: { align: PROPERTY_ALIGN_SCHEMA, verticalAlign: z.enum(["top", "middle", "bottom"]), colSpan: z.number().int().positive(), rowSpan: z.number().int().positive() },
  code_block: { lang: PROPERTY_SHORT_STRING_SCHEMA },
  code_syntax: { lang: PROPERTY_SHORT_STRING_SCHEMA },
  equation: { texExpression: PROPERTY_SHORT_STRING_SCHEMA, caption: PROPERTY_CAPTION_SCHEMA },
  inline_equation: { texExpression: PROPERTY_SHORT_STRING_SCHEMA },
  callout: { variant: PROPERTY_SHORT_STRING_SCHEMA, title: PROPERTY_SHORT_STRING_SCHEMA },
  img: { url: PROPERTY_SHORT_STRING_SCHEMA, imageUrl: PROPERTY_SHORT_STRING_SCHEMA, width: PROPERTY_WIDTH_SCHEMA, height: PROPERTY_WIDTH_SCHEMA, align: PROPERTY_ALIGN_SCHEMA, caption: PROPERTY_CAPTION_SCHEMA, crop: PROPERTY_CROP_SCHEMA, alt: PROPERTY_SHORT_STRING_SCHEMA, title: PROPERTY_SHORT_STRING_SCHEMA },
  video: { url: PROPERTY_SHORT_STRING_SCHEMA, width: PROPERTY_WIDTH_SCHEMA, height: PROPERTY_WIDTH_SCHEMA, align: PROPERTY_ALIGN_SCHEMA, caption: PROPERTY_CAPTION_SCHEMA, title: PROPERTY_SHORT_STRING_SCHEMA },
  audio: { url: PROPERTY_SHORT_STRING_SCHEMA, align: PROPERTY_ALIGN_SCHEMA, caption: PROPERTY_CAPTION_SCHEMA, title: PROPERTY_SHORT_STRING_SCHEMA },
  file: { url: PROPERTY_SHORT_STRING_SCHEMA, name: PROPERTY_SHORT_STRING_SCHEMA, align: PROPERTY_ALIGN_SCHEMA, caption: PROPERTY_CAPTION_SCHEMA, title: PROPERTY_SHORT_STRING_SCHEMA },
  media_embed: { url: PROPERTY_SHORT_STRING_SCHEMA, width: PROPERTY_WIDTH_SCHEMA, height: PROPERTY_WIDTH_SCHEMA, align: PROPERTY_ALIGN_SCHEMA, caption: PROPERTY_CAPTION_SCHEMA, title: PROPERTY_SHORT_STRING_SCHEMA },
  mermaid: { source: PROPERTY_SHORT_STRING_SCHEMA, theme: z.enum(["default", "neutral", "forest", "dark"]), caption: PROPERTY_CAPTION_SCHEMA, width: PROPERTY_WIDTH_SCHEMA, align: PROPERTY_ALIGN_SCHEMA },
  drawing: { strokes: DRAWING_NODE_DATA_SCHEMA.shape.strokes, shapes: DRAWING_SHAPES_SCHEMA, caption: PROPERTY_CAPTION_SCHEMA, width: PROPERTY_WIDTH_SCHEMA, align: PROPERTY_ALIGN_SCHEMA },
  barchart: {
    chartType: CHART_TYPE_SCHEMA, title: PROPERTY_SHORT_STRING_SCHEMA, labels: BARCHART_NODE_DATA_SCHEMA.shape.labels, datasets: BARCHART_NODE_DATA_SCHEMA.shape.datasets, caption: PROPERTY_CAPTION_SCHEMA,
    xAxisLabel: PROPERTY_SHORT_STRING_SCHEMA, yAxisLabel: PROPERTY_SHORT_STRING_SCHEMA, showValues: z.boolean(), showLegend: z.boolean(), showGrid: z.boolean(), beginAtZero: z.boolean(),
    barRadius: z.number().min(0).max(20), width: PROPERTY_WIDTH_SCHEMA, align: PROPERTY_ALIGN_SCHEMA,
  },
  plot: {
    functions: PLOT_NODE_DATA_SCHEMA.shape.functions, xMin: z.number().finite(), xMax: z.number().finite(), yMin: z.number().finite(), yMax: z.number().finite(),
    title: PROPERTY_SHORT_STRING_SCHEMA, caption: PROPERTY_CAPTION_SCHEMA, xAxisLabel: PROPERTY_SHORT_STRING_SCHEMA, yAxisLabel: PROPERTY_SHORT_STRING_SCHEMA,
    showGrid: z.boolean(), showLegend: z.boolean(), width: PROPERTY_WIDTH_SCHEMA, align: PROPERTY_ALIGN_SCHEMA,
  },
  column: { width: PROPERTY_WIDTH_SCHEMA },
  footnoteDefinition: { identifier: PROPERTY_SHORT_STRING_SCHEMA },
  footnoteReference: { identifier: PROPERTY_SHORT_STRING_SCHEMA },
  footnoteInput: { identifier: PROPERTY_SHORT_STRING_SCHEMA },
  footnote: { identifier: PROPERTY_SHORT_STRING_SCHEMA },
  ref: { target: REF_NODE_DATA_SCHEMA.shape.target, form: REF_NODE_DATA_SCHEMA.shape.form.unwrap() },
  cite: { keys: CITE_NODE_DATA_SCHEMA.shape.keys, locator: CITE_NODE_DATA_SCHEMA.shape.locator.unwrap(), form: CITE_NODE_DATA_SCHEMA.shape.form.unwrap() },
  theorem: { kind: THEOREM_NODE_DATA_SCHEMA.shape.kind, title: THEOREM_NODE_DATA_SCHEMA.shape.title.unwrap() },
  entry: ENTRY_FIELD_SCHEMAS,
  bibliography: { entries: BIBLIOGRAPHY_NODE_DATA_SCHEMA.shape.entries, style: BIBLIOGRAPHY_NODE_DATA_SCHEMA.shape.style.unwrap(), title: BIBLIOGRAPHY_NODE_DATA_SCHEMA.shape.title.unwrap() },
})

export interface NativeElementSchemaDescription {
  schema: Readonly<Record<string, unknown>>
  example: Readonly<Record<string, unknown>>
  editableProperties: Readonly<Record<string, unknown>>
}

/** Describe the canonical node shape plus the exact allowlisted editable properties. */
export function nativeElementSchemaDescription(type: string): NativeElementSchemaDescription | null {
  const parsedType = ELEMENT_TYPE_SCHEMA.safeParse(type)
  if (!parsedType.success) return null
  const specific = NODE_SPECIFIC_SCHEMAS[type]
  const specificShape = specific instanceof z.ZodObject ? specific.shape : {}
  const nodeSchema = z.object({
    id: z.string().min(1),
    type: z.literal(type),
    children: z.array(PLATE_NODE_SCHEMA),
    ...specificShape,
  }).passthrough()
  const properties = NATIVE_ELEMENT_EDITABLE_PROPERTY_SCHEMAS[type] ?? {}
  const example: Record<string, unknown> = { id: "node-id", type, children: [] }
  if (type === "p") example.children = [{ text: "Example text" }]
  if (type === "equation" || type === "inline_equation") example.texExpression = "x^2"
  if (type === "mermaid") example.source = "graph TD\n  A --> B"
  if (type === "drawing") { example.shapes = DRAWING_SHAPE_EXAMPLE; example.strokes = []; example.caption = "System overview"; example.children = [{ text: "" }] }
  if (type === "barchart") {
    Object.assign(example, { chartType: "bar", title: "Revenue", labels: ["Q1", "Q2", "Q3"], datasets: [{ label: "2026", data: [12, 19, 15] }], yAxisLabel: "USD (m)", caption: "Quarterly revenue", children: [{ text: "" }] })
  }
  if (type === "plot") {
    Object.assign(example, { functions: [{ expression: "sin(x)" }, { expression: "x^2/10" }], xMin: -6.28, xMax: 6.28, caption: "Two curves", children: [{ text: "" }] })
  }
  if (type === "ref") { example.target = "figure-node-id"; example.children = [{ text: "" }] }
  if (type === "cite") { example.keys = ["smith2020"]; example.children = [{ text: "" }] }
  if (type === "theorem") { example.kind = THEOREM_KINDS[0]; example.children = [{ type: "p", children: [{ text: "Every bounded monotone sequence converges." }] }] }
  if (type === "entry") { Object.assign(example, ENTRY_KIND_DEFINITIONS.experience.example); example.children = [{ text: "" }] }
  if (type === "bibliography") {
    example.entries = [{ key: "smith2020", type: "article", title: "A study of things", authors: ["Smith, Jane", "Doe, John"], year: 2020, venue: "Journal of Things", volume: "3", pages: "1-10", doi: "10.1000/xyz123" }]
    example.style = "ieee"
    example.children = [{ text: "" }]
  }
  const optionalProperties = Object.fromEntries(Object.entries(properties).map(([key, schema]) => [key, schema.optional()]))
  return {
    schema: z.toJSONSchema(nodeSchema),
    example,
    editableProperties: z.toJSONSchema(z.object(optionalProperties).strict()).properties as Readonly<Record<string, unknown>>,
  }
}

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
