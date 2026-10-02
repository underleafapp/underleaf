'use client';

import { SlashInputPlugin, SlashPlugin } from '@platejs/slash-command/react';
import { type SlateEditor, KEYS } from 'platejs';

import { lazyEditorElement } from '@/components/editor/lazy-element';

const SlashInputElement = lazyEditorElement(async () => {
  const module = await import('@/components/ui/slash-node');
  return { default: module.SlashInputElement };
});

export const SlashKit = [
  SlashPlugin.configure({
    options: {
      triggerQuery: (editor: SlateEditor) =>
        !editor.api.some({
          match: { type: editor.getType(KEYS.codeBlock) },
        }),
    },
  }),
  SlashInputPlugin.withComponent(SlashInputElement),
];
