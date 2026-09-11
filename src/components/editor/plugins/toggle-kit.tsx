'use client';

import { TogglePlugin } from '@platejs/toggle/react';

import { IndentKit } from '@/components/editor/plugins/indent-kit';
import { ToggleElement } from '@/components/ui/toggle-node';

export const ToggleKit = [
  ...IndentKit,
  TogglePlugin.configure({
    // A toggle is a visual block, not a trap. Empty toggles can be exited with
    // Enter and converted back to text with Backspace at their start.
    rules: {
      break: { empty: 'reset' },
      delete: { start: 'reset' },
    },
    node: { component: ToggleElement },
  }),
];
