'use client';

import { createPlatePlugin } from 'platejs/react';

import { EditorToolbarButtons } from '@/components/ui/editor-toolbar-buttons';
import { FixedToolbar } from '@/components/ui/fixed-toolbar';

export const FixedToolbarKit = [
  createPlatePlugin({
    key: 'fixed-toolbar',
    editOnly: true,
    render: {
      beforeEditable: () => (
        <FixedToolbar>
          <EditorToolbarButtons />
        </FixedToolbar>
      ),
    },
  }),
];
