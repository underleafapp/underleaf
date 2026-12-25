export const CUSTOM_DOCUMENT_NODE_TYPES = ['mermaid', 'drawing', 'barchart', 'plot', 'terminal'] as const
export type CustomDocumentNodeType = (typeof CUSTOM_DOCUMENT_NODE_TYPES)[number]

export interface CustomNodeDefinition {
  readonly type: CustomDocumentNodeType
  readonly create: () => Record<string, unknown>
}

/** Runtime-neutral custom-node vocabulary shared by all editor surfaces. */
export const CUSTOM_DOCUMENT_NODE_DEFINITIONS: readonly CustomNodeDefinition[] = [
  {
    type: 'mermaid',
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
    create: () => ({ type: 'drawing', strokes: [], caption: '', children: [{ text: '' }] }),
  },
  {
    type: 'barchart',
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
export function findCustomDocumentNodeDefinition(type: string): CustomNodeDefinition | undefined {
  return customNodeDefinitionsByType.get(type as CustomDocumentNodeType)
}

export function createCustomDocumentNode(type: CustomDocumentNodeType): Record<string, unknown> {
  const definition = findCustomDocumentNodeDefinition(type)
  if (!definition) throw new Error(`Unknown custom document node: ${type}`)
  return definition.create()
}
