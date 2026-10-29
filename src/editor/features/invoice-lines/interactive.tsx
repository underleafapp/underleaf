'use client'

import { createPlatePlugin } from 'platejs/react'

import { InvoiceLinesElement } from '@/components/ui/invoice-lines-node'

export const InvoiceLinesPlugin = createPlatePlugin({
  key: 'invoice_lines',
  node: {
    isElement: true,
    isVoid: true,
  },
}).withComponent(InvoiceLinesElement)

export const InvoiceLinesKit = [InvoiceLinesPlugin]
