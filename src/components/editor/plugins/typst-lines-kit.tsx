'use client';

import type { CSSProperties } from 'react';
import { NodeApi, type DecoratedRange, type TElement, type TText } from 'platejs';
import { createPlatePlugin, PlateLeaf, type PlateLeafProps } from 'platejs/react';
import { engineLayoutStore, freshBlock } from '@/features/typst/typst-layout';

/**
 * The PDF's own line breaks on the page: a top-level paragraph, heading or
 * quote that the engine (Typst) has laid out breaks its lines exactly where
 * the engine did. The line breaks are decorations, never content: a new
 * line starts with a forced break (`::before`, so the text is untouched), a
 * word Typst hyphenated gets its hyphen drawn, and each line of justified
 * text gets the word spacing the page view measures for it
 * (`applyWordSpacing` in use-page-layout.ts).
 *
 * A block that has been edited since the engine laid it out has no
 * decorations, so it wraps on its own until the engine answers.
 */

const TEXT_BLOCKS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote']);

/** UTF-16 offset into the block's text → a point in one of its text nodes. */
function locate(block: TElement, blockPath: number[], offset: number): { path: number[]; offset: number } | undefined {
  let remaining = offset;
  for (const [text, path] of NodeApi.texts(block)) {
    const length = (text as TText).text.length;
    if (remaining < length) return { path: [...blockPath, ...path], offset: remaining };
    remaining -= length;
  }
  return undefined;
}

function rangeOf(block: TElement, blockPath: number[], start: number, end: number): { anchor: { path: number[]; offset: number }; focus: { path: number[]; offset: number } } | undefined {
  const anchor = locate(block, blockPath, start);
  const last = locate(block, blockPath, end - 1);
  if (!anchor || !last) return undefined;
  return { anchor, focus: { path: last.path, offset: last.offset + 1 } };
}

type Point = { path: number[]; offset: number };
type Range = { anchor: Point; focus: Point };

/**
 * The decorations for a block's engine lines. A line after the first only
 * breaks where the text moves on: one that starts at or before the line above
 * (the engine reports a heading's number as its own line, say) would force a
 * break before the first character, leaving the number alone above the title.
 */
export function engineLineRanges(block: TElement, path: number[], lines: readonly { start: number; hyphen: boolean }[]): Array<Range & { ulLine?: number; ulBreak?: true; ulHyphen?: true }> {
  const length = NodeApi.string(block).length;
  const ranges: Array<Range & { ulLine?: number; ulBreak?: true; ulHyphen?: true }> = [];
  lines.forEach((line, index) => {
    const end = lines[index + 1]?.start ?? length;
    if (end <= line.start) return;
    const whole = rangeOf(block, path, line.start, end);
    // Lines are numbered from 1 so the first is still truthy as a leaf property.
    if (whole) ranges.push({ ...whole, ulLine: index + 1 });
    if (index > 0 && line.start > lines[index - 1]!.start) {
      const first = rangeOf(block, path, line.start, line.start + 1);
      if (first) ranges.push({ ...first, ulBreak: true });
    }
    if (line.hyphen && index + 1 < lines.length) {
      const last = rangeOf(block, path, end - 1, end);
      if (last) ranges.push({ ...last, ulHyphen: true });
    }
  });
  return ranges;
}

const cachedLineRanges = new WeakMap<object, { index: number; lines: readonly { start: number; hyphen: boolean }[]; ranges: DecoratedRange[] }>();

export const TypstLinesPlugin = createPlatePlugin({
  key: 'typstLines',
  decorate: ({ editor, entry: [node, path] }) => {
    if (path.length !== 1) return undefined;
    const block = node as TElement;
    if (typeof block.type !== 'string' || !TEXT_BLOCKS.has(block.type)) return undefined;
    const engine = freshBlock(engineLayoutStore(editor).getState(), block);
    if (!engine || engine.lines.length < 2) return undefined;
    const blockIndex = path[0]!;
    const cached = cachedLineRanges.get(block);
    if (cached && cached.index === blockIndex && cached.lines === engine.lines) return cached.ranges;
    const ranges = engineLineRanges(block, path, engine.lines) as DecoratedRange[];
    cachedLineRanges.set(block, { index: blockIndex, lines: engine.lines, ranges });
    return ranges;
  },
});

function LineLeaf(props: PlateLeafProps) {
  const line = props.leaf.ulLine as number;
  return <PlateLeaf {...props} attributes={{ ...props.attributes, 'data-ul-line': line } as typeof props.attributes} style={{ wordSpacing: `var(--ul-ws-${line}, 0px)` }} />;
}

/**
 * A line that starts after a page break opens the gap above itself: the page
 * view sets `--pv-gap-line-N` (and `--pv-break-line-N: block`) on the block
 * for line N, and the break's `::before` becomes a block that tall (sheet-css.ts).
 */
function BreakLeaf(props: PlateLeafProps) {
  const line = props.leaf.ulLine as number;
  return (
    <PlateLeaf
      {...props}
      className="ul-line-break"
      attributes={{ ...props.attributes, 'data-ul-break': line } as typeof props.attributes}
      style={{ '--pv-line-gap': `var(--pv-gap-line-${line}, auto)`, '--pv-line-break': `var(--pv-break-line-${line}, inline)` } as CSSProperties}
    />
  );
}

function HyphenLeaf(props: PlateLeafProps) {
  return <PlateLeaf {...props} className="ul-line-hyphen" />;
}

export const TypstLinesKit = [
  TypstLinesPlugin,
  createPlatePlugin({ key: 'ulLine', node: { isLeaf: true, component: LineLeaf } }),
  createPlatePlugin({ key: 'ulBreak', node: { isLeaf: true, component: BreakLeaf } }),
  createPlatePlugin({ key: 'ulHyphen', node: { isLeaf: true, component: HyphenLeaf } }),
];
