import type { ZodType } from "zod"

import {
  CANONICAL_ELEMENT_TYPES,
  PLATE_NODE_SCHEMA,
} from "./schema"
import { NODE_SPECIFIC_SCHEMAS } from "./node-schemas"

export { CANONICAL_ELEMENT_TYPES }

export type CanonicalNodeType = (typeof CANONICAL_ELEMENT_TYPES)[number]

export interface NodePluginBinding {
  /** Feature definition that owns both runtime registrations. */
  feature: string
  /** Named interactive plugin that owns this node's live editor behavior. */
  interactive: string
  /** Named static plugin used by viewers and codec/export surfaces. */
  static: string
}

export interface NodeExporterSupport {
  /** The print view (PDF): every canonical node has a static print component. */
  print: boolean
  markdown: boolean
  html: boolean
  docx: boolean
}

export interface NodeAgentCapabilities {
  read: boolean
  insert: boolean
  replace: boolean
  remove: boolean
  move: boolean
}

export interface CanonicalNodeDefinition {
  type: CanonicalNodeType
  /** Generic Plate schema or the additional data schema for this node. */
  schema: ZodType<unknown>
  plugin: NodePluginBinding
  exporter: NodeExporterSupport
  agent: NodeAgentCapabilities
}

type NodePluginMap = Record<CanonicalNodeType, NodePluginBinding>

/**
 * The only hand-authored part of the node registry is the plugin binding
 * table. Its key is exhaustive over CANONICAL_ELEMENT_TYPES, so adding a
 * persisted type without choosing both editor surfaces is a type error.
 *
 * The RF-048 runtime feature registries consume these bindings to associate
 * their ordered plugin arrays with the persisted node vocabulary.
 */
const NODE_PLUGIN_BINDINGS: NodePluginMap = {
  p: { feature: "basic-blocks", interactive: "ParagraphPlugin", static: "BaseParagraphPlugin" },
  h1: { feature: "basic-blocks", interactive: "H1Plugin", static: "BaseH1Plugin" },
  h2: { feature: "basic-blocks", interactive: "H2Plugin", static: "BaseH2Plugin" },
  h3: { feature: "basic-blocks", interactive: "H3Plugin", static: "BaseH3Plugin" },
  h4: { feature: "basic-blocks", interactive: "H4Plugin", static: "BaseH4Plugin" },
  h5: { feature: "basic-blocks", interactive: "H5Plugin", static: "BaseH5Plugin" },
  h6: { feature: "basic-blocks", interactive: "H6Plugin", static: "BaseH6Plugin" },
  blockquote: { feature: "basic-blocks", interactive: "BlockquotePlugin", static: "BaseBlockquotePlugin" },
  hr: { feature: "basic-blocks", interactive: "HorizontalRulePlugin", static: "BaseHorizontalRulePlugin" },
  pagebreak: { feature: "page-break", interactive: "PageBreakPlugin", static: "BasePageBreakPlugin" },
  code_block: { feature: "code-block", interactive: "CodeBlockPlugin", static: "BaseCodeBlockPlugin" },
  code_line: { feature: "code-block", interactive: "CodeLinePlugin", static: "BaseCodeLinePlugin" },
  code_syntax: { feature: "code-block", interactive: "CodeSyntaxPlugin", static: "BaseCodeSyntaxPlugin" },
  table: { feature: "table", interactive: "TablePlugin", static: "BaseTablePlugin" },
  tr: { feature: "table", interactive: "TableRowPlugin", static: "BaseTableRowPlugin" },
  table_row: { feature: "table", interactive: "TableRowPlugin", static: "BaseTableRowPlugin" },
  td: { feature: "table", interactive: "TableCellPlugin", static: "BaseTableCellPlugin" },
  th: { feature: "table", interactive: "TableCellHeaderPlugin", static: "BaseTableCellHeaderPlugin" },
  table_cell: { feature: "table", interactive: "TableCellPlugin", static: "BaseTableCellPlugin" },
  table_header_cell: { feature: "table", interactive: "TableCellHeaderPlugin", static: "BaseTableCellHeaderPlugin" },
  equation: { feature: "math", interactive: "EquationPlugin", static: "BaseEquationPlugin" },
  inline_equation: { feature: "math", interactive: "InlineEquationPlugin", static: "BaseInlineEquationPlugin" },
  callout: { feature: "callout", interactive: "CalloutPlugin", static: "BaseCalloutPlugin" },
  toc: { feature: "toc", interactive: "TocPlugin", static: "BaseTocPlugin" },
  img: { feature: "media", interactive: "ImagePlugin", static: "BaseImagePlugin" },
  video: { feature: "media", interactive: "VideoPlugin", static: "BaseVideoPlugin" },
  audio: { feature: "media", interactive: "AudioPlugin", static: "BaseAudioPlugin" },
  file: { feature: "media", interactive: "FilePlugin", static: "BaseFilePlugin" },
  media_embed: { feature: "media", interactive: "MediaEmbedPlugin", static: "BaseMediaEmbedPlugin" },
  placeholder: { feature: "media", interactive: "PlaceholderPlugin", static: "BasePlaceholderPlugin" },
  mermaid: { feature: "custom:mermaid", interactive: "MermaidPlugin", static: "BaseMermaidPlugin" },
  drawing: { feature: "custom:drawing", interactive: "DrawingPlugin", static: "BaseDrawingPlugin" },
  barchart: { feature: "custom:barchart", interactive: "ChartPlugin", static: "BaseChartPlugin" },
  plot: { feature: "custom:plot", interactive: "PlotPlugin", static: "BasePlotPlugin" },
  terminal: { feature: "custom:terminal", interactive: "TerminalPlugin", static: "BaseTerminalPlugin" },
  toggle: { feature: "toggle", interactive: "TogglePlugin", static: "BaseTogglePlugin" },
  column_group: { feature: "column", interactive: "ColumnPlugin", static: "BaseColumnPlugin" },
  column: { feature: "column", interactive: "ColumnItemPlugin", static: "BaseColumnItemPlugin" },
  footnoteDefinition: { feature: "footnote", interactive: "FootnoteDefinitionPlugin", static: "BaseFootnoteKit" },
  footnoteReference: { feature: "footnote", interactive: "FootnoteReferencePlugin", static: "BaseFootnoteKit" },
  footnoteInput: { feature: "footnote", interactive: "FootnoteInputPlugin", static: "BaseFootnoteKit" },
  footnote: { feature: "footnote", interactive: "FootnotePlugin", static: "BaseFootnoteKit" },
  li: { feature: "list", interactive: "ListPlugin", static: "BaseListPlugin" },
  lic: { feature: "list", interactive: "ListPlugin", static: "BaseListPlugin" },
  a: { feature: "link", interactive: "LinkPlugin", static: "BaseLinkPlugin" },
  date: { feature: "date", interactive: "DatePlugin", static: "BaseDatePlugin" },
  ref: { feature: "references", interactive: "RefPlugin", static: "BaseRefPlugin" },
  cite: { feature: "references", interactive: "CitePlugin", static: "BaseCitePlugin" },
  bibliography: { feature: "references", interactive: "BibliographyPlugin", static: "BaseBibliographyPlugin" },
  theorem: { feature: "theorem", interactive: "TheoremPlugin", static: "BaseTheoremPlugin" },
  entry: { feature: "entry", interactive: "EntryPlugin", static: "BaseEntryPlugin" },
}


const ALL_AGENT_CAPABILITIES: NodeAgentCapabilities = {
  read: true,
  insert: true,
  replace: true,
  remove: true,
  move: true,
}

const ALL_STATIC_EXPORTERS: NodeExporterSupport = {
  print: true,
  markdown: true,
  html: true,
  docx: true,
}

function buildNodeDefinition(type: CanonicalNodeType): CanonicalNodeDefinition {
  const schema = NODE_SPECIFIC_SCHEMAS[type] ?? PLATE_NODE_SCHEMA
  return Object.freeze({
    type,
    schema,
    plugin: Object.freeze({ ...NODE_PLUGIN_BINDINGS[type] }),
    exporter: Object.freeze({ ...ALL_STATIC_EXPORTERS }),
    agent: Object.freeze({ ...ALL_AGENT_CAPABILITIES }),
  })
}

/** Canonical persisted node metadata, in the same order as the schema enum. */
export const NODE_DEFINITION_REGISTRY: readonly CanonicalNodeDefinition[] = Object.freeze(
  CANONICAL_ELEMENT_TYPES.map(buildNodeDefinition),
)

/** Descriptive alias for callers that prefer the domain name over the storage name. */
export const NodeDefinitionRegistry = NODE_DEFINITION_REGISTRY
export const CANONICAL_NODE_DEFINITIONS = NODE_DEFINITION_REGISTRY

const definitionsByType = new Map(NODE_DEFINITION_REGISTRY.map((definition) => [definition.type, definition]))

export function findNodeDefinition(type: string): CanonicalNodeDefinition | undefined {
  return definitionsByType.get(type as CanonicalNodeType)
}

export interface NodeDefinitionParityIssue {
  code: "duplicate-canonical-type" | "missing-definition" | "unknown-definition" | "missing-registration"
  type?: string
  message: string
}

/**
 * Validate registry parity independently of runtime Plate/React modules.
 * Keeping this pure makes it suitable for a contract test and for CI tooling.
 */
export function findNodeDefinitionParityIssues(
  definitions: readonly CanonicalNodeDefinition[] = NODE_DEFINITION_REGISTRY,
): NodeDefinitionParityIssue[] {
  const issues: NodeDefinitionParityIssue[] = []
  const canonicalTypes = new Set<string>()
  for (const type of CANONICAL_ELEMENT_TYPES) {
    if (canonicalTypes.has(type)) {
      issues.push({ code: "duplicate-canonical-type", type, message: `Duplicate canonical node type: ${type}` })
    }
    canonicalTypes.add(type)
  }

  const seen = new Set<string>()
  for (const definition of definitions) {
    if (seen.has(definition.type)) {
      issues.push({ code: "duplicate-canonical-type", type: definition.type, message: `Duplicate node definition: ${definition.type}` })
      continue
    }
    seen.add(definition.type)
    if (!canonicalTypes.has(definition.type)) {
      issues.push({ code: "unknown-definition", type: definition.type, message: `Node definition is not canonical: ${definition.type}` })
      continue
    }
    const missing: string[] = []
    if (!definition.schema) missing.push("schema")
    if (!definition.plugin?.feature.trim()) missing.push("feature")
    if (!definition.plugin?.interactive.trim()) missing.push("interactive plugin")
    if (!definition.plugin?.static.trim()) missing.push("static plugin")
    if (!definition.exporter || typeof definition.exporter.print !== "boolean") missing.push("exporter support")
    if (!definition.agent || !definition.agent.read || !definition.agent.insert || !definition.agent.replace) missing.push("agent capability")
    if (missing.length > 0) {
      issues.push({
        code: "missing-registration",
        type: definition.type,
        message: `${definition.type} is missing ${missing.join(", ")}`,
      })
    }
  }

  for (const type of CANONICAL_ELEMENT_TYPES) {
    if (!seen.has(type)) {
      issues.push({ code: "missing-definition", type, message: `No node definition registered for ${type}` })
    }
  }
  return issues
}

export function assertNodeDefinitionParity(
  definitions: readonly CanonicalNodeDefinition[] = NODE_DEFINITION_REGISTRY,
): void {
  const issues = findNodeDefinitionParityIssues(definitions)
  if (issues.length > 0) throw new Error(issues.map((issue) => issue.message).join("; "))
}
