import { useEffect, type RefObject } from 'react';
import type { PlateEditor } from 'platejs/react';

import { HEADER_PX } from '@/components/progressive-fade';

/** Room kept under the caret at the bottom of the canvas: the floating toolbar, and about two lines above it. */
export const CARET_BOTTOM_ROOM_PX = 104;
/** Room kept over the caret at the top: the header the canvas scrolls under, and a little air. */
const CARET_TOP_ROOM_PX = HEADER_PX + 12;
/** Room beside the caret in a block that scrolls sideways (wide code, a wide table). */
const CARET_SIDE_ROOM_PX = 12;

/** How far to scroll so a caret from `top` to `bottom` sits between the edges `from` and `to`; 0 when it does already. */
export function scrollToClear(top: number, bottom: number, from: number, to: number): number {
  // A line taller than the room left: show where it starts.
  if (bottom > to) return Math.min(bottom - to, top - from);
  if (top < from) return top - from;
  return 0;
}

/** The caret's box. An empty line gives a collapsed range none, so its element's box stands in. */
function caretBox(range: Range): DOMRect | undefined {
  const box = range.getBoundingClientRect();
  if (box.height > 0) return box;
  const node = range.startContainer;
  const element = node instanceof Element ? node : node.parentElement;
  const line = element?.getBoundingClientRect();
  // An element with several lines cannot say which one the caret is on.
  return line && line.height > 0 && line.height < 80 ? line : undefined;
}

/** Scrolls the canvas (and any block between it and the caret that scrolls sideways) until the caret is in clear view. */
function clearCaret(range: Range, canvas: HTMLElement): void {
  const box = caretBox(range);
  if (!box) return;
  const start = range.startContainer;
  for (let at = start instanceof Element ? start : start.parentElement; at; at = at.parentElement) {
    if (at.scrollWidth > at.clientWidth + 1 && at !== document.documentElement) {
      const edge = at.getBoundingClientRect();
      const by = scrollToClear(box.left, box.left + 1, edge.left + CARET_SIDE_ROOM_PX, edge.right - CARET_SIDE_ROOM_PX);
      if (by) at.scrollLeft += by;
    }
    if (at === canvas) break;
  }
  const view = canvas.getBoundingClientRect();
  const by = scrollToClear(box.top, box.bottom, view.top + CARET_TOP_ROOM_PX, view.bottom - CARET_BOTTOM_ROOM_PX);
  if (by) canvas.scrollTop += by;
}

/** Slate calls this when an edit moved the selection: scrolls to the end the person is moving. */
export function scrollEditorSelectionIntoView(canvas: HTMLElement | null, editor: PlateEditor, domRange: Range): void {
  if (!canvas) return;
  const focus = domRange.cloneRange();
  focus.collapse(isBackward(editor));
  clearCaret(focus, canvas);
}

function isBackward(editor: PlateEditor): boolean {
  const { selection } = editor;
  if (!selection) return false;
  const start = editor.api.start(selection);
  return !!start && start.offset === selection.focus.offset && start.path.join() === selection.focus.path.join();
}

/**
 * Typing on a line, or moving to one with the arrow keys, that the bottom toolbar or the header covers scrolls it clear.
 * The browser moves the caret itself then, and to it a covered line is in view.
 */
export function useCaretInView(canvasRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let frame = 0;
    const check = () => {
      frame = 0;
      const selection = window.getSelection();
      if (!selection?.isCollapsed || selection.rangeCount === 0) return;
      const range = selection.getRangeAt(0);
      if (!canvas.contains(range.startContainer)) return;
      const box = caretBox(range);
      const view = canvas.getBoundingClientRect();
      // Only a caret that is on screen but covered: a shortcut never brings back a caret the person scrolled away from.
      if (!box || box.bottom < view.top || box.top > view.bottom) return;
      clearCaret(range, canvas);
    };
    const schedule = (event: Event) => {
      if (event instanceof KeyboardEvent && (event.key.length === 1 || ['Shift', 'Meta', 'Control', 'Alt'].includes(event.key))) return;
      if (!frame) frame = requestAnimationFrame(check);
    };
    canvas.addEventListener('keydown', schedule);
    canvas.addEventListener('input', schedule);
    return () => {
      canvas.removeEventListener('keydown', schedule);
      canvas.removeEventListener('input', schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [canvasRef]);
}
