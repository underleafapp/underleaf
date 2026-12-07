'use client'

import { BlockSelectionPlugin } from '@platejs/selection/react'
import { KEYS, type TElement } from 'platejs'
import { createPlatePlugin } from 'platejs/react'

import { BlockMenu } from '@/components/ui/block-menu'

/**
 * Plate owns block selection state and keyboard/clipboard behavior. Underleaf
 * only supplies the product action menu rendered from Plate's menu state.
 */
export const UNDERLEAF_EDITOR_SCROLL_ATTRIBUTE = 'data-underleaf-editor-scroll'

export function editorScrollSelector(editorUid: string): string {
  return `[${UNDERLEAF_EDITOR_SCROLL_ATTRIBUTE}="${editorUid}"]`
}

const FIGURE_TYPES = new Set<string>([KEYS.img, 'mermaid', 'drawing', 'barchart', 'plot', 'terminal', KEYS.toc, 'bibliography'])

function isSelectableBlock(element: TElement): boolean {
  // These nodes are structural/internals. Selecting them creates an invalid
  // block action target and conflicts with their own table/code interactions.
  return !new Set<string>([KEYS.column, KEYS.codeLine, KEYS.td]).has(element.type)
}

export const BlockSelectionKit = [
  BlockSelectionPlugin.configure(({ editor }) => ({
    options: {
      enableContextMenu: true,
      isSelectable: (element) => isSelectableBlock(element),
      areaOptions: (() => {
        const scrollSelector = editorScrollSelector(editor.meta.uid ?? 'underleaf-editor')
        return {
          boundaries: scrollSelector,
          container: scrollSelector,
          selectables: `${scrollSelector} .slate-selectable`,
        }
      })(),
    },
  })),
  // A click on a figure (a chart, graph, diagram or drawing has no caret of
  // its own) puts the selection in it, so the Block tab shows its settings.
  // Clicks on the figure's own fields and buttons keep their behaviour.
  createPlatePlugin({
    key: 'underleaf-select-figure',
    handlers: {
      onMouseDown: ({ editor, event }) => {
        if (event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey) return
        const target = event.target as HTMLElement | null
        if (!target || target.closest('input, textarea, select, button, a, [role="button"], [contenteditable="true"]')) return
        const element = target.closest<HTMLElement>('[data-slate-node="element"][data-slate-void="true"]')
        if (!element) return
        const node = editor.api.toSlateNode(element) as TElement | undefined
        if (!node || !FIGURE_TYPES.has(node.type)) return
        const path = editor.api.findPath(node)
        const start = path && editor.api.start(path)
        if (start) editor.tf.select(start)
      },
    },
  }),
  createPlatePlugin({
    key: 'underleaf-block-menu',
    render: {
      afterEditable: () => <BlockMenu />,
    },
  }),
]
