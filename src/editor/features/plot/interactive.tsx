'use client'

import { createPlatePlugin } from 'platejs/react'

import { PlotElement } from '@/components/ui/plot-node'

export const PlotPlugin = createPlatePlugin({
  key: 'plot',
  node: {
    isElement: true,
    isVoid: true,
  },
}).withComponent(PlotElement)

export const PlotKit = [PlotPlugin]
