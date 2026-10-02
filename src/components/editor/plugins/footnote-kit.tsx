'use client';

import {
  FootnoteDefinitionPlugin,
  FootnoteInputPlugin,
  FootnoteReferencePlugin,
} from '@platejs/footnote/react';

import { lazyEditorElement } from '@/components/editor/lazy-element';

const FootnoteDefinitionElement = lazyEditorElement(async () => {
  const module = await import('@/components/ui/footnote-node');
  return { default: module.FootnoteDefinitionElement };
});
const FootnoteInputElement = lazyEditorElement(async () => {
  const module = await import('@/components/ui/footnote-node');
  return { default: module.FootnoteInputElement };
});
const FootnoteReferenceElement = lazyEditorElement(async () => {
  const module = await import('@/components/ui/footnote-node');
  return { default: module.FootnoteReferenceElement };
});

export const FootnoteKit = [
  FootnoteInputPlugin.withComponent(FootnoteInputElement),
  FootnoteReferencePlugin.withComponent(FootnoteReferenceElement),
  FootnoteDefinitionPlugin.withComponent(FootnoteDefinitionElement),
];
