import { createSlatePlugin } from 'platejs'

import {
  BibliographyElementStatic,
  CiteElementStatic,
  RefElementStatic,
} from '@underleaf/document-export/reference-elements-static'

export const BaseRefPlugin = createSlatePlugin({
  key: 'ref',
  node: { isElement: true, isInline: true, isVoid: true },
}).withComponent(RefElementStatic)

export const BaseCitePlugin = createSlatePlugin({
  key: 'cite',
  node: { isElement: true, isInline: true, isVoid: true },
}).withComponent(CiteElementStatic)

export const BaseBibliographyPlugin = createSlatePlugin({
  key: 'bibliography',
  node: { isElement: true, isVoid: true },
}).withComponent(BibliographyElementStatic)

export const BaseReferencesKit = [BaseRefPlugin, BaseCitePlugin, BaseBibliographyPlugin]
