'use client'

import { createPlatePlugin } from 'platejs/react'

import { lazyEditorElement } from '@/components/editor/lazy-element'

// The edit card loads after the editor shell, like the theorem header.
const EntryElement = lazyEditorElement(async () => ({ default: (await import('@/components/ui/entry-node')).EntryElement }))

export const EntryPlugin = createPlatePlugin({
  key: 'entry',
  node: { isElement: true, isVoid: true },
}).withComponent(EntryElement)

export const EntryKit = [EntryPlugin]
