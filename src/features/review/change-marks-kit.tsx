'use client';

import type { DecoratedRange } from 'platejs';
import { createPlatePlugin, PlateLeaf, type PlateEditor, type PlateLeafProps } from 'platejs/react';

import type { BlockNode } from '@/features/local-agent/turn-changes';
import { markBlock, removedText, type BlockMarks, type TextMark } from './change-marks';

/** The blocks to compare the page with, by id: how each was, or null for one that was not there. */
export type Originals = ReadonlyMap<string, BlockNode | null>;

const originalsOf = new WeakMap<object, Originals>();
const marksOf = new WeakMap<object, { before: BlockNode | null; marks: BlockMarks }>();

/** A block's marks, worked out again only when the block or what it is compared with changes. */
export function marksFor(before: BlockNode | null, node: BlockNode): BlockMarks {
  const known = marksOf.get(node);
  if (known && known.before === before) return known.marks;
  const marks = markBlock(before, node);
  marksOf.set(node, { before, marks });
  return marks;
}

/** Draws how the editor's blocks differ from `originals`: decorations over the text, never content. */
export function showChanges(editor: PlateEditor, originals: Originals | undefined): void {
  const had = originalsOf.get(editor);
  if (originals && originals.size > 0) originalsOf.set(editor, originals);
  else if (had) originalsOf.delete(editor);
  else return;
  editor.api.redecorate();
}

const ChangeMarksPlugin = createPlatePlugin({
  key: 'changeMarks',
  decorate: ({ editor, entry: [node, path] }) => {
    if (path.length !== 1) return undefined;
    const originals = originalsOf.get(editor);
    const id = (node as BlockNode).id;
    const before = id ? originals?.get(id) : undefined;
    if (before === undefined) return undefined;
    return marksFor(before, node as BlockNode).text.map((mark) => ({
      anchor: { path: [...path, ...mark.path], offset: mark.start },
      focus: { path: [...path, ...mark.path], offset: mark.end },
      ulChange: mark,
    }) as unknown as DecoratedRange);
  },
});

function ChangeLeaf(props: PlateLeafProps) {
  const mark = props.leaf.ulChange as TextMark;
  return (
    <PlateLeaf
      {...props}
      attributes={{
        ...props.attributes,
        ...(mark.removedBefore !== undefined ? { 'data-removed-before': mark.removedBefore } : {}),
        ...(mark.removedAfter !== undefined ? { 'data-removed-after': mark.removedAfter } : {}),
      } as PlateLeafProps['attributes']}
    >
      {mark.added ? <span className="ul-added">{props.children}</span> : props.children}
    </PlateLeaf>
  );
}

export const ChangeMarksKit = [ChangeMarksPlugin, createPlatePlugin({ key: 'ulChange', node: { isLeaf: true, component: ChangeLeaf } })];

const cssString = (text: string) => `"${text.replace(/[\\"]/g, '\\$&').replace(/</g, '\\3c ').replace(/\n/g, '\\a ')}"`;

export interface RemovedBlock { node: BlockNode; prev?: string }

/** Styles for whole blocks: new ones, ones changed beyond their words, removed ones, and the one being looked at. */
export function changeStyles(view: 'live' | 'version', blocks: readonly BlockNode[], originals: Originals, removed: readonly RemovedBlock[], current?: string): string {
  // A block being edited has a wrapper around it (its handle and drop area); a read-only one is only itself.
  const block = view === 'live' ? '.slate-blockWrapper' : '[data-slate-node="element"]';
  const at = (id: string) => `[data-editor-view="${view}"] ${block}[data-block-id=${cssString(id)}]`;
  const rules: string[] = [];
  for (const node of blocks) {
    const before = node.id ? originals.get(node.id) : undefined;
    if (!node.id || before === undefined) continue;
    const { whole } = marksFor(before, node);
    if (whole) rules.push(`${at(node.id)}{background-color:var(--dt-${whole === 'added' ? 'ok-surface' : 'change-surface'});border-radius:3px}`);
    if (node.id === current) rules.push(`${at(node.id)}{box-shadow:-10px 0 0 -7px var(--brand)}`);
  }
  const first = blocks[0]?.id;
  const present = new Set(blocks.map((node) => node.id));
  const gone = new Map<string, string[]>();
  for (const { node, prev } of removed) {
    const text = removedText(node);
    const anchor = prev && present.has(prev) ? `${at(prev)}::after` : first ? `${at(first)}::before` : undefined;
    if (anchor) gone.set(anchor, [...(gone.get(anchor) ?? []), text || 'Removed block']);
  }
  for (const [selector, texts] of gone) rules.push(`${selector}{content:${cssString(texts.join('\n'))};display:block;margin:.5em 0;white-space:pre-wrap;text-decoration:line-through;color:var(--destructive);background:var(--dt-danger-surface);border-radius:3px}`);
  return rules.join('\n');
}
