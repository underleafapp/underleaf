import type { ZodType } from 'zod'

import {
  BARCHART_NODE_DATA_SCHEMA,
  DRAWING_NODE_DATA_SCHEMA,
  MERMAID_NODE_DATA_SCHEMA,
} from './node-schemas'

export const CUSTOM_DOCUMENT_NODE_TYPES = ['mermaid', 'drawing', 'barchart'] as const
export type CustomDocumentNodeType = (typeof CUSTOM_DOCUMENT_NODE_TYPES)[number]

export interface CustomNodeDefinition {
  readonly type: CustomDocumentNodeType
  readonly dataSchema: ZodType<unknown>
  readonly toolbar: { readonly label: string; readonly slashKeywords: readonly string[] }
  readonly markdownTag: string
  readonly typstRenderer: CustomDocumentNodeType
  readonly create: () => Record<string, unknown>
}

/** Runtime-neutral custom-node vocabulary shared by all editor surfaces. */
export const CUSTOM_DOCUMENT_NODE_DEFINITIONS: readonly CustomNodeDefinition[] = [
  {
    type: 'mermaid',
    dataSchema: MERMAID_NODE_DATA_SCHEMA,
    toolbar: { label: 'Mermaid diagram', slashKeywords: ['diagram', 'flowchart'] },
    markdownTag: 'underleaf-mermaid',
    typstRenderer: 'mermaid',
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
    typstRenderer: 'drawing',
    create: () => ({ type: 'drawing', strokes: [], caption: '', children: [{ text: '' }] }),
  },
  {
    type: 'barchart',
    dataSchema: BARCHART_NODE_DATA_SCHEMA,
    toolbar: { label: 'Bar chart', slashKeywords: ['chart', 'data', 'bar'] },
    markdownTag: 'underleaf-barchart',
    typstRenderer: 'barchart',
    create: () => ({
      type: 'barchart',
      title: 'Quarterly Results',
      labels: ['Q1', 'Q2', 'Q3', 'Q4'],
      datasets: [{ label: 'Performance', data: [15, 28, 42, 60] }],
      caption: '',
      children: [{ text: '' }],
    }),
  },
]

export function createCustomDocumentNode(type: CustomDocumentNodeType): Record<string, unknown> {
  const definition = CUSTOM_DOCUMENT_NODE_DEFINITIONS.find((node) => node.type === type)
  if (!definition) throw new Error(`Unknown custom document node: ${type}`)
  return definition.create()
}
