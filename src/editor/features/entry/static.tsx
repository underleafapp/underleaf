import { createSlatePlugin } from 'platejs'

import { EntryElementStatic } from '@underleaf/document-export/entry-element-static'

export const BaseEntryPlugin = createSlatePlugin({
  key: 'entry',
  node: { isElement: true, isVoid: true },
}).withComponent(EntryElementStatic)

export const BaseEntryKit = [BaseEntryPlugin]
