'use client';

import type { DecoratedRange, TElement } from 'platejs';
import { createPlatePlugin, PlateLeaf, type PlateLeafProps } from 'platejs/react';
import { matchRange } from '@/features/find/find-matches';
import { currentMatches, matchesInBlock, useFindStore } from '@/features/find/find-store';
import { FIND_HIGHLIGHTS } from '@/features/find/find-highlights';

/**
 * Find in document, where the browser can't draw the matches itself
 * (find-highlights.ts): the matches of the find bar's query are drawn as
 * decorations (never content), the current one stronger. The bar calls
 * `editor.api.redecorate()` when its query or position changes.
 */
export const FindPlugin = createPlatePlugin({
  key: 'find',
  decorate: ({ editor, entry: [node, path] }) => {
    // Where the browser draws the matches itself (find-highlights.ts), no block is decorated.
    if (FIND_HIGHLIGHTS || !useFindStore.getState().open) return undefined;
    const here = matchesInBlock(editor, path);
    if (here.length === 0) return undefined;
    const matches = currentMatches(editor);
    const current = useFindStore.getState().current;
    const ranges: DecoratedRange[] = [];
    for (const index of here) {
      const range = matchRange(node as TElement, matches[index]!);
      if (range) ranges.push({ ...range, ulFind: index === current ? 'current' : 'match' } as DecoratedRange);
    }
    return ranges;
  },
});

function FindLeaf(props: PlateLeafProps) {
  const current = props.leaf.ulFind === 'current';
  return <PlateLeaf {...props} className={current ? 'rounded-[2px] bg-brand/50 ul-find-current' : 'rounded-[2px] bg-brand/20'} />;
}

export const FindKit = [FindPlugin, createPlatePlugin({ key: 'ulFind', node: { isLeaf: true, component: FindLeaf } })];
