'use client';

import { createPlatePlugin } from 'platejs/react';
import { PageBreakElement } from '@/components/ui/page-break-node';

export const PageBreakPlugin = createPlatePlugin({
  key: 'pagebreak',
  node: {
    isElement: true,
    isVoid: true,
  },
}).withComponent(PageBreakElement);

export const PageBreakKit = [PageBreakPlugin];
