import { createSlatePlugin } from 'platejs'

import { TheoremElementStatic } from '@underleaf/document-export/theorem-element-static'

export const BaseTheoremPlugin = createSlatePlugin({
  key: 'theorem',
  node: { isElement: true },
}).withComponent(TheoremElementStatic)

export const BaseTheoremKit = [BaseTheoremPlugin]
