'use client';

import { createPlatePlugin } from 'platejs/react';
import { lazy, Suspense } from 'react';

import { FloatingToolbar } from '@/components/ui/floating-toolbar';
// The toolbar shell mounts only once its buttons have loaded, so a first
// selection never shows an empty pill while the lazy chunk arrives.
const LoadedFloatingToolbar = lazy(() =>
  import('@/components/ui/editor-toolbar-buttons').then(({ EditorToolbarButtons }) => ({
    default: function LoadedFloatingToolbar() {
      return (
        <FloatingToolbar>
          <EditorToolbarButtons />
        </FloatingToolbar>
      );
    },
  }))
);

export const FloatingToolbarKit = [
  createPlatePlugin({
    key: 'floating-toolbar',
    render: {
      afterEditable: () => (
        <Suspense fallback={null}>
          <LoadedFloatingToolbar />
        </Suspense>
      ),
    },
  }),
];
