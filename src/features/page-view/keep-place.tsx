import { Component, type ReactNode, type RefObject } from 'react';

import { HEADER_PX } from '@/components/header-height';

/** A place in the text: a point between two characters, or a whole element where there is no text. */
type Anchor = { range: Range | Element; top: number };

/** The part of the canvas a person reads: under the header, above its bottom edge. */
function readable(canvas: HTMLElement): { top: number; bottom: number } {
  const box = canvas.getBoundingClientRect();
  return { top: box.top + HEADER_PX, bottom: box.bottom };
}

function topOf(range: Range | Element): number | undefined {
  const box = (range instanceof Range ? range.getClientRects()[0] : undefined) ?? (range instanceof Range ? range.startContainer.parentElement : range)?.getBoundingClientRect();
  return box && box.height > 0 ? box.top : undefined;
}

/** The line the person is on: the caret's while it is in view, otherwise the first line under the header. */
export function placeInView(canvas: HTMLElement): Anchor | undefined {
  const { top, bottom } = readable(canvas);
  const editable = canvas.querySelector('[data-slate-editor="true"]');
  const selection = window.getSelection();
  if (editable && selection?.rangeCount && editable.contains(selection.focusNode)) {
    const range = document.createRange();
    range.setStart(selection.focusNode!, selection.focusOffset);
    const at = topOf(range);
    if (at !== undefined && at >= top && at < bottom) return { range, top: at };
  }
  // At the very top the page's own top edge is what stays.
  if (!editable || canvas.scrollTop <= 1) return undefined;
  const blocks = editable.querySelectorAll('[data-slate-node="element"]');
  // Blocks run down the page in order, so the first in view is found by halving.
  let low = 0;
  let high = blocks.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (blocks[middle]!.getBoundingClientRect().bottom <= top) low = middle + 1;
    else high = middle;
  }
  const block = blocks[low];
  if (!block) return undefined;
  const text = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  for (let node = text.nextNode(); node; node = text.nextNode()) {
    const range = document.createRange();
    range.selectNodeContents(node);
    const lines = Array.from(range.getClientRects());
    const line = lines.findIndex((box) => box.top >= top && box.height > 0);
    if (line < 0) continue;
    // Somewhere on that line: the text shares its characters evenly enough between lines to find one.
    range.setStart(node, Math.floor((line / lines.length) * (node as Text).length));
    range.collapse(true);
    const at = topOf(range);
    if (at !== undefined) return { range, top: at };
  }
  const at = topOf(block);
  return at === undefined ? undefined : { range: block, top: at };
}

const FOLLOW_MS = 800;
const OWN_MOVES = ['wheel', 'pointerdown', 'keydown'] as const;

/** Runs `restore` each frame for a moment, or until the person moves by themselves. */
function follow(restore: () => void): () => void {
  const until = performance.now() + FOLLOW_MS;
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const type of OWN_MOVES) window.removeEventListener(type, stop, true);
  };
  const tick = () => {
    restore();
    if (performance.now() < until) frame = requestAnimationFrame(tick);
    else stop();
  };
  for (const type of OWN_MOVES) window.addEventListener(type, stop, true);
  frame = requestAnimationFrame(tick);
  return stop;
}

interface KeepPlaceProps {
  canvasRef: RefObject<HTMLElement | null>;
  /** Changes whenever the text is about to be laid out at another width or scale. */
  layout: string;
  children?: ReactNode;
}

/**
 * Keeps the line the person is on at the same height when the text is laid out again: the side panel opening, the
 * window narrowing, a zoom in the continuous view. A class for `getSnapshotBeforeUpdate`, the one moment React offers
 * between knowing the next layout and drawing it.
 */
export class KeepPlace extends Component<KeepPlaceProps> {
  override getSnapshotBeforeUpdate(previous: KeepPlaceProps): Anchor | null {
    const canvas = this.props.canvasRef.current;
    if (!canvas || previous.layout === this.props.layout) return null;
    return placeInView(canvas) ?? null;
  }

  private stopFollowing: (() => void) | undefined;

  override componentDidUpdate(previous: KeepPlaceProps, _state: unknown, anchor: Anchor | null) {
    const canvas = this.props.canvasRef.current;
    if (!canvas || !anchor) return;
    const restore = () => {
      const now = topOf(anchor.range);
      if (now !== undefined && Math.abs(now - anchor.top) >= 1) canvas.scrollTop += now - anchor.top;
    };
    this.stopFollowing?.();
    restore();
    // Pages are placed after this draw, pushing the line down again: follow it until the person scrolls or types.
    if ((previous.layout === 'pages') !== (this.props.layout === 'pages')) this.stopFollowing = follow(restore);
  }

  override componentWillUnmount() {
    this.stopFollowing?.();
  }

  override render() {
    return this.props.children ?? null;
  }
}
