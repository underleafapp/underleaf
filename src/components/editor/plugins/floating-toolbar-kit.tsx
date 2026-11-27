'use client';

import { createPlatePlugin } from 'platejs/react';
import { lazy, Suspense } from 'react';

import { FloatingToolbar } from '@/components/ui/floating-toolbar';
const FloatingToolbarButtons = lazy(() => import('@/components/ui/editor-toolbar-buttons').then(module => ({ default: module.EditorToolbarButtons })));

export const FloatingToolbarKit = [
  createPlatePlugin({
    key: 'floating-toolbar',
    render: {
      afterEditable: () => (
        <FloatingToolbar>
          <Suspense fallback={null}><FloatingToolbarButtons /></Suspense>
        </FloatingToolbar>
      ),
    },
  }),
];
