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
  createPlatePlugin({
    key: 'underleaf-block-menu',
    render: {
      afterEditable: () => <BlockMenu />,
    },
  }),
]
