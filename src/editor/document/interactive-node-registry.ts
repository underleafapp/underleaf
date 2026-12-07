import type { AnyPluginConfig } from 'platejs'

import { ChartKit } from '@/editor/features/chart/interactive'
import { DrawingKit } from '@/editor/features/drawing/interactive'
import { MermaidKit } from '@/editor/features/mermaid/interactive'
import { PlotKit } from '@/editor/features/plot/interactive'
import { TerminalKit } from '@/editor/features/terminal/interactive'

import { CUSTOM_DOCUMENT_NODE_DEFINITIONS, type CustomNodeDefinition } from '@underleaf/document-export/custom-node-definitions'

export type InteractiveCustomNodeDefinition = CustomNodeDefinition & { readonly editorKit: readonly AnyPluginConfig[] }

export const INTERACTIVE_CUSTOM_NODE_REGISTRY: readonly InteractiveCustomNodeDefinition[] = [
  { ...CUSTOM_DOCUMENT_NODE_DEFINITIONS[0], editorKit: MermaidKit },
  { ...CUSTOM_DOCUMENT_NODE_DEFINITIONS[1], editorKit: DrawingKit },
  { ...CUSTOM_DOCUMENT_NODE_DEFINITIONS[2], editorKit: ChartKit },
  { ...CUSTOM_DOCUMENT_NODE_DEFINITIONS[3], editorKit: PlotKit },
  { ...CUSTOM_DOCUMENT_NODE_DEFINITIONS[4], editorKit: TerminalKit },
]
