'use client';

import { createPlatePlugin } from 'platejs/react';
import { MermaidElement } from '@/components/ui/mermaid-node';

export const MermaidPlugin = createPlatePlugin({
  key: 'mermaid',
  node: {
    isElement: true,
    isVoid: true,
  },
}).withComponent(MermaidElement);

export const MermaidKit = [MermaidPlugin];
