'use client'

import { createPlatePlugin } from 'platejs/react'

import { BibliographyElement, CiteElement, RefElement } from '@/components/ui/reference-nodes'

export const RefPlugin = createPlatePlugin({
  key: 'ref',
  node: { isElement: true, isInline: true, isVoid: true },
}).withComponent(RefElement)

export const CitePlugin = createPlatePlugin({
  key: 'cite',
  node: { isElement: true, isInline: true, isVoid: true },
}).withComponent(CiteElement)

export const BibliographyPlugin = createPlatePlugin({
  key: 'bibliography',
  node: { isElement: true, isVoid: true },
}).withComponent(BibliographyElement)

export const ReferencesKit = [RefPlugin, CitePlugin, BibliographyPlugin]
