'use client'

import { BlockSelectionPlugin } from '@platejs/selection/react'
import { createPlatePlugin } from 'platejs/react'

import { BlockMenu } from '@/components/ui/block-menu'

/**
 * Plate owns block selection state and keyboard/clipboard behavior. Underleaf
 * only supplies the product action menu rendered from Plate's menu state.
 */
export const BlockSelectionKit = [
  BlockSelectionPlugin.configure({
    options: {
      enableContextMenu: true,
    },
  }),
  createPlatePlugin({
    key: 'underleaf-block-menu',
    render: {
      afterEditable: () => <BlockMenu />,
    },
  }),
]
