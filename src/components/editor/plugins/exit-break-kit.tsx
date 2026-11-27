'use client';

import { ExitBreakPlugin } from 'platejs';
import type { PlateEditor } from 'platejs/react';

import { insertPageBreakAtCaret } from '@/components/editor/page-break-transforms';

export const ExitBreakKit = [
  ExitBreakPlugin.configure({
    shortcuts: {
      // In body text this starts a new page, as in a word processor. Inside
      // a table, code block or callout it leaves the block, as before.
      insert: {
        keys: 'mod+enter',
        handler: ({ editor }) => {
          if (!insertPageBreakAtCaret(editor as PlateEditor)) editor.tf.insertExitBreak();
        },
      },
      insertBefore: { keys: 'mod+shift+enter' },
    },
  }),
];
