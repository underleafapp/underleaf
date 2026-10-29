import { createSlatePlugin } from 'platejs'

import { InvoiceLinesElementStatic } from '@underleaf/document-export/headless-static-elements'

export const BaseInvoiceLinesPlugin = createSlatePlugin({
  key: 'invoice_lines',
  node: {
    isElement: true,
    isVoid: true,
  },
}).withComponent(InvoiceLinesElementStatic)

export const BaseInvoiceLinesKit = [BaseInvoiceLinesPlugin]
