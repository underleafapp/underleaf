'use client';

import { SlashInputPlugin, SlashPlugin } from '@platejs/slash-command/react';
import type { FunctionComponent } from 'react';
import { type SlateEditor, type TComboboxInputElement, KEYS } from 'platejs';
import type { PlateElementProps } from 'platejs/react';

import { lazyEditorElement } from '@/components/editor/lazy-element';

const loadSlashNode = () => import('@/components/ui/slash-node');

type SlashInputProps = PlateElementProps<TComboboxInputElement>;

const LazySlashInputElement = lazyEditorElement<TComboboxInputElement>(async () => {
  const module = await loadSlashNode();
  return { default: module.SlashInputElement };
});

// The menu stays out of the editor chunk but is fetched with it. Once it has
// arrived it renders directly: a suspended first render would hold the menu
// back for React's fallback delay, and keys typed in that gap are lost.
let LoadedSlashInputElement: FunctionComponent<SlashInputProps> | null = null;
if (typeof window !== 'undefined') {
  void loadSlashNode().then(
    (module) => { LoadedSlashInputElement = module.SlashInputElement; },
    () => undefined
  );
}

function SlashInputElement(props: SlashInputProps) {
  const Loaded = LoadedSlashInputElement;
  return Loaded ? <Loaded {...props} /> : <LazySlashInputElement {...props} />;
}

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
