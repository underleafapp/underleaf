import { BaseChartKit } from "@/components/editor/plugins/chart-base-kit"
import { BaseDrawingKit } from "@/components/editor/plugins/drawing-base-kit"
import { BaseMermaidKit } from "@/components/editor/plugins/mermaid-base-kit"
import { ChartKit } from "@/components/editor/plugins/chart-kit"
import { DrawingKit } from "@/components/editor/plugins/drawing-kit"
import { MermaidKit } from "@/components/editor/plugins/mermaid-kit"
import type { AnyPluginConfig } from "platejs"
import type { ZodType } from "zod"
import {
  BARCHART_NODE_DATA_SCHEMA,
  DRAWING_NODE_DATA_SCHEMA,
  MERMAID_NODE_DATA_SCHEMA,
} from "./node-schemas"

export {
  CANONICAL_NODE_DEFINITIONS,
  NODE_DEFINITION_REGISTRY,
  NodeDefinitionRegistry,
  findNodeDefinition,
  findNodeDefinitionParityIssues,
  assertNodeDefinitionParity,
} from "./node-definition-registry"

export const CUSTOM_DOCUMENT_NODE_TYPES = ["mermaid", "drawing", "barchart"] as const
export type CustomDocumentNodeType = (typeof CUSTOM_DOCUMENT_NODE_TYPES)[number]

type CustomNodeDescriptor = {
  type: CustomDocumentNodeType
  editorKit: readonly AnyPluginConfig[]
  staticKit: readonly AnyPluginConfig[]
  dataSchema: ZodType<unknown>
  toolbar: { label: string; slashKeywords: readonly string[] }
  markdownTag: string
  typstRenderer: CustomDocumentNodeType
  create: () => Record<string, unknown>
}

/**
 * Custom nodes are the only document types that need product-owned adapters.
 * Native Plate features remain composed from their packages; interactive and
 * static custom plugins, factories, and export names are kept together here.
 */
export const DocumentNodeRegistry: readonly CustomNodeDescriptor[] = [
  {
    type: "mermaid",
    editorKit: MermaidKit,
    staticKit: BaseMermaidKit,
    dataSchema: MERMAID_NODE_DATA_SCHEMA,
    toolbar: { label: "Mermaid diagram", slashKeywords: ["diagram", "flowchart"] },
    markdownTag: "underleaf-mermaid",
    typstRenderer: "mermaid",
    create: () => ({
      type: "mermaid",
      source: "graph TD\n  A[Start] --> B{Process}\n  B -->|Yes| C[Result]\n  B -->|No| D[Retry]",
      theme: "default",
      caption: "",
      children: [{ text: "" }],
    }),
  },
  {
    type: "drawing",
    editorKit: DrawingKit,
    staticKit: BaseDrawingKit,
    dataSchema: DRAWING_NODE_DATA_SCHEMA,
    toolbar: { label: "Freehand drawing", slashKeywords: ["draw", "sketch", "canvas"] },
    markdownTag: "underleaf-drawing",
    typstRenderer: "drawing",
    create: () => ({ type: "drawing", strokes: [], caption: "", children: [{ text: "" }] }),
  },
  {
    type: "barchart",
    editorKit: ChartKit,
    staticKit: BaseChartKit,
    dataSchema: BARCHART_NODE_DATA_SCHEMA,
    toolbar: { label: "Bar chart", slashKeywords: ["chart", "data", "bar"] },
    markdownTag: "underleaf-barchart",
    typstRenderer: "barchart",
    create: () => ({
      type: "barchart",
      title: "Quarterly Results",
      labels: ["Q1", "Q2", "Q3", "Q4"],
      datasets: [{ label: "Performance", data: [15, 28, 42, 60] }],
      caption: "",
      children: [{ text: "" }],
    }),
  },
]

export const CustomEditorKit = DocumentNodeRegistry.flatMap((node) => node.editorKit)
export const CustomStaticKit = DocumentNodeRegistry.flatMap((node) => node.staticKit)

export function createCustomDocumentNode(type: CustomDocumentNodeType): Record<string, unknown> {
  const descriptor = DocumentNodeRegistry.find((node) => node.type === type)
  if (!descriptor) throw new Error(`Unknown custom document node: ${type}`)
  return descriptor.create()
}
