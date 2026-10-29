import type { AnyPluginConfig } from 'platejs'

import { ChartKit } from '@/editor/features/chart/interactive'
import { DrawingKit } from '@/editor/features/drawing/interactive'
import { InvoiceLinesKit } from '@/editor/features/invoice-lines/interactive'
import { MermaidKit } from '@/editor/features/mermaid/interactive'

import { CUSTOM_DOCUMENT_NODE_DEFINITIONS, type CustomNodeDefinition } from './custom-node-definitions'

export type InteractiveCustomNodeDefinition = CustomNodeDefinition & { readonly editorKit: readonly AnyPluginConfig[] }

export const INTERACTIVE_CUSTOM_NODE_REGISTRY: readonly InteractiveCustomNodeDefinition[] = [
  { ...CUSTOM_DOCUMENT_NODE_DEFINITIONS[0], editorKit: MermaidKit },
  { ...CUSTOM_DOCUMENT_NODE_DEFINITIONS[1], editorKit: DrawingKit },
  { ...CUSTOM_DOCUMENT_NODE_DEFINITIONS[2], editorKit: ChartKit },
  { ...CUSTOM_DOCUMENT_NODE_DEFINITIONS[3], editorKit: InvoiceLinesKit },
]
