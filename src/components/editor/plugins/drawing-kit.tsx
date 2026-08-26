'use client';

import { createPlatePlugin } from 'platejs/react';
import { DrawingElement } from '@/components/ui/drawing-node';

export const DrawingPlugin = createPlatePlugin({
  key: 'drawing',
  node: {
    isElement: true,
    isVoid: true,
  },
}).withComponent(DrawingElement);

export const DrawingKit = [DrawingPlugin];
