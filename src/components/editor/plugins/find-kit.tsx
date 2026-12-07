'use client';

import type { DecoratedRange, TElement } from 'platejs';
import { createPlatePlugin, PlateLeaf, type PlateLeafProps } from 'platejs/react';
import { matchRange } from '@/features/find/find-matches';
import { currentMatches, useFindStore } from '@/features/find/find-store';

/**
 * Find in document: the matches of the find bar's query are drawn as
 * decorations (never content), the current one stronger. The bar calls
 * `editor.api.redecorate()` when its query or position changes.
 */
export const FindPlugin = createPlatePlugin({
  key: 'find',
  decorate: ({ editor, entry: [node, path] }) => {
    if (!useFindStore.getState().open) return undefined;
    const matches = currentMatches(editor);
    if (matches.length === 0) return undefined;
    const current = useFindStore.getState().current;
    const ranges: DecoratedRange[] = [];
    matches.forEach((match, index) => {
      if (match.path.length !== path.length || match.path.some((step, i) => step !== path[i])) return;
      const range = matchRange(node as TElement, match);
      if (range) ranges.push({ ...range, ulFind: index === current ? 'current' : 'match' } as DecoratedRange);
    });
    return ranges;
  },
});

function FindLeaf(props: PlateLeafProps) {
  const current = props.leaf.ulFind === 'current';
  return <PlateLeaf {...props} className={current ? 'rounded-[2px] bg-brand/50 ul-find-current' : 'rounded-[2px] bg-brand/20'} />;
}

export const FindKit = [FindPlugin, createPlatePlugin({ key: 'ulFind', node: { isLeaf: true, component: FindLeaf } })];
