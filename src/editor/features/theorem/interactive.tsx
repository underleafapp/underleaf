'use client'

import { createPlatePlugin } from 'platejs/react'

import { lazyEditorElement } from '@/components/editor/lazy-element'

// The header controls pull in numbering, so the element loads after the editor shell.
const TheoremElement = lazyEditorElement(async () => ({ default: (await import('@/components/ui/theorem-node')).TheoremElement }))

export const TheoremPlugin = createPlatePlugin({
  key: 'theorem',
  node: { isElement: true },
}).withComponent(TheoremElement)

export const TheoremKit = [TheoremPlugin]
