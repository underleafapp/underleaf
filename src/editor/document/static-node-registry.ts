import type { AnyPluginConfig } from 'platejs'

import { BaseChartKit } from '@/editor/features/chart/static'
import { BaseDrawingKit } from '@/editor/features/drawing/static'
import { BaseInvoiceLinesKit } from '@/editor/features/invoice-lines/static'
import { BaseMermaidKit } from '@/editor/features/mermaid/static'

import { CUSTOM_DOCUMENT_NODE_DEFINITIONS, type CustomNodeDefinition } from './custom-node-definitions'

export type StaticCustomNodeDefinition = CustomNodeDefinition & { readonly staticKit: readonly AnyPluginConfig[] }

export const STATIC_CUSTOM_NODE_REGISTRY: readonly StaticCustomNodeDefinition[] = [
  { ...CUSTOM_DOCUMENT_NODE_DEFINITIONS[0], staticKit: BaseMermaidKit },
  { ...CUSTOM_DOCUMENT_NODE_DEFINITIONS[1], staticKit: BaseDrawingKit },
  { ...CUSTOM_DOCUMENT_NODE_DEFINITIONS[2], staticKit: BaseChartKit },
  { ...CUSTOM_DOCUMENT_NODE_DEFINITIONS[3], staticKit: BaseInvoiceLinesKit },
]
