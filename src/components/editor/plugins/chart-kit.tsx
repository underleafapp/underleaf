'use client';

import { createPlatePlugin } from 'platejs/react';
import { ChartElement } from '@/components/ui/chart-node';

export const ChartPlugin = createPlatePlugin({
  key: 'barchart',
  node: {
    isElement: true,
    isVoid: true,
  },
}).withComponent(ChartElement);

export const ChartKit = [ChartPlugin];
