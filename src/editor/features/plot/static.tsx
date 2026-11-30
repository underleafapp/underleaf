import { createSlatePlugin } from 'platejs'

import { PlotElementStatic } from '@/components/ui/plot-node-static'

export const BasePlotPlugin = createSlatePlugin({
  key: 'plot',
  node: {
    isElement: true,
    isVoid: true,
  },
}).withComponent(PlotElementStatic)

export const BasePlotKit = [BasePlotPlugin]
