import type { ZodType } from 'zod'

import {
  BARCHART_NODE_DATA_SCHEMA,
  DRAWING_NODE_DATA_SCHEMA,
  MERMAID_NODE_DATA_SCHEMA,
  PLOT_NODE_DATA_SCHEMA,
  TERMINAL_NODE_DATA_SCHEMA,
} from "@underleaf/document-core/schema"

export const CUSTOM_DOCUMENT_NODE_TYPES = ['mermaid', 'drawing', 'barchart', 'plot', 'terminal'] as const
export type CustomDocumentNodeType = (typeof CUSTOM_DOCUMENT_NODE_TYPES)[number]

export interface CustomNodeDefinition {
  readonly type: CustomDocumentNodeType
  readonly dataSchema: ZodType<unknown>
  readonly toolbar: { readonly label: string; readonly slashKeywords: readonly string[] }
  readonly markdownTag: string
  readonly create: () => Record<string, unknown>
}

/** Runtime-neutral custom-node vocabulary shared by all editor surfaces. */
export const CUSTOM_DOCUMENT_NODE_DEFINITIONS: readonly CustomNodeDefinition[] = [
  {
    type: 'mermaid',
    dataSchema: MERMAID_NODE_DATA_SCHEMA,
    toolbar: { label: 'Mermaid diagram', slashKeywords: ['diagram', 'flowchart'] },
    markdownTag: 'underleaf-mermaid',
    create: () => ({
      type: 'mermaid',
      source: 'graph TD\n  A[Start] --> B{Process}\n  B -->|Yes| C[Result]\n  B -->|No| D[Retry]',
      theme: 'default',
      caption: '',
      children: [{ text: '' }],
    }),
  },
  {
    type: 'drawing',
    dataSchema: DRAWING_NODE_DATA_SCHEMA,
    toolbar: { label: 'Freehand drawing', slashKeywords: ['draw', 'sketch', 'canvas'] },
    markdownTag: 'underleaf-drawing',
    create: () => ({ type: 'drawing', strokes: [], caption: '', children: [{ text: '' }] }),
  },
  {
    type: 'barchart',
    dataSchema: BARCHART_NODE_DATA_SCHEMA,
    toolbar: { label: 'Bar chart', slashKeywords: ['chart', 'data', 'bar'] },
    markdownTag: 'underleaf-barchart',
    create: () => ({
      type: 'barchart',
      title: 'Quarterly Results',
      labels: ['Q1', 'Q2', 'Q3', 'Q4'],
      datasets: [{ label: 'Performance', data: [15, 28, 42, 60] }],
      caption: '',
      children: [{ text: '' }],
    }),
  },
  {
    type: 'plot',
    dataSchema: PLOT_NODE_DATA_SCHEMA,
    toolbar: { label: 'Graph', slashKeywords: ['graph', 'plot', 'function', 'curve'] },
    markdownTag: 'underleaf-plot',
    create: () => ({
      type: 'plot',
      functions: [{ expression: 'sin(x)' }],
      xMin: -10,
      xMax: 10,
      caption: '',
      children: [{ text: '' }],
    }),
  },
  {
    type: 'terminal',
    dataSchema: TERMINAL_NODE_DATA_SCHEMA,
    toolbar: { label: 'Terminal output', slashKeywords: ['terminal', 'console', 'shell', 'command', 'output', 'cli'] },
    markdownTag: 'underleaf-terminal',
    create: () => ({
      type: 'terminal',
      source: '$ npm test\n\x1b[32m✓\x1b[0m 12 tests passed',
      title: '',
      theme: 'dark',
      caption: '',
      children: [{ text: '' }],
    }),
  },
]

const customNodeDefinitionsByType = new Map(
  CUSTOM_DOCUMENT_NODE_DEFINITIONS.map((definition) => [definition.type, definition]),
)
const customNodeDefinitionsByMarkdownTag = new Map(
  CUSTOM_DOCUMENT_NODE_DEFINITIONS.map((definition) => [definition.markdownTag, definition]),
)

export function findCustomDocumentNodeDefinition(type: string): CustomNodeDefinition | undefined {
  return customNodeDefinitionsByType.get(type as CustomDocumentNodeType)
}

export function findCustomDocumentNodeDefinitionByMarkdownTag(markdownTag: string): CustomNodeDefinition | undefined {
  return customNodeDefinitionsByMarkdownTag.get(markdownTag)
}

export function createCustomDocumentNode(type: CustomDocumentNodeType): Record<string, unknown> {
  const definition = findCustomDocumentNodeDefinition(type)
  if (!definition) throw new Error(`Unknown custom document node: ${type}`)
  return definition.create()
}
