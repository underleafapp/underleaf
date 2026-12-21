import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { KEYS } from 'platejs';
import type { PlateEditor } from 'platejs/react';

import { nearestTopLevelBlock } from '@/components/editor/plugins/dnd-kit';
import { DragGhost, DropIndicator } from './drop-indicator';

interface Line {
  top: number;
  left: number;
  width: number;
}

interface Drop {
  /** Top-level index the new block takes. */
  index: number;
  line: Line;
}

/** Where a block released at `clientY` would go: before or after the nearest top-level block. */
function dropAt(editor: PlateEditor, clientY: number): Drop | null {
  const target = nearestTopLevelBlock(editor, clientY);
  if (!target) return null;
  const index = editor.children.findIndex((node) => node.id === target.element.id);
  if (index < 0) return null;
  const rect = target.node.getBoundingClientRect();
  const after = clientY >= rect.top + rect.height / 2;
  return { index: after ? index + 1 : index, line: { top: (after ? rect.bottom : rect.top) - 1, left: rect.left, width: rect.width } };
}

function scrollParent(node: HTMLElement | null): HTMLElement | null {
  for (let current = node; current; current = current.parentElement) {
    const overflow = getComputedStyle(current).overflowY;
    if ((overflow === 'auto' || overflow === 'scroll') && current.scrollHeight > current.clientHeight) return current;
  }
  return null;
}

/**
 * Drags a block tile onto the page. Pointer based, like the outline's reorder, so both feel the same:
 * a label follows the pointer, the page shows one line where the block will go, and Escape cancels.
 * `drop` receives an empty paragraph already placed at that spot and selected, to insert into as at the caret.
 */
export function useInsertDrag(editor: PlateEditor) {
  const [state, setState] = useState<{ x: number; y: number; label: string; line: Line | null } | undefined>(undefined);
  const suppressClick = useRef(false);
  const cleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanup.current?.(), []);

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>, label: string, insert: () => void) => {
    if (event.button !== 0) return;
    const startX = event.clientX;
    const startY = event.clientY;
    const tile = event.currentTarget;
    let dragging = false;
    let last = { x: startX, y: startY };
    let drop: Drop | null = null;
    let timer = 0;

    const update = () => {
      const over = document.elementFromPoint(last.x, last.y);
      drop = over?.closest('aside[aria-label="Document panel"], [data-insert-picker], header') ? null : dropAt(editor, last.y);
      setState({ x: last.x, y: last.y, label, line: drop?.line ?? null });
    };
    const move = (e: PointerEvent) => {
      last = { x: e.clientX, y: e.clientY };
      if (!dragging) {
        if (Math.hypot(last.x - startX, last.y - startY) < 5) return;
        dragging = true;
        suppressClick.current = true;
        try {
          tile.setPointerCapture(e.pointerId);
        } catch {
          // The pointer is already gone.
        }
        // Keep the page scrolling while the pointer rests near its top or bottom edge.
        timer = window.setInterval(() => {
          const root = editor.api.toDOMNode(editor);
          const scroller = scrollParent(root ?? null);
          if (!scroller) return;
          const box = scroller.getBoundingClientRect();
          if (last.y < box.top + 56) scroller.scrollTop -= 14;
          else if (last.y > box.bottom - 56) scroller.scrollTop += 14;
          update();
        }, 16);
      }
      update();
    };
    const finish = (commit: boolean) => {
      tile.removeEventListener('pointermove', move);
      tile.removeEventListener('pointerup', up);
      tile.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key, true);
      window.clearInterval(timer);
      cleanup.current = null;
      if (!dragging) return;
      setState(undefined);
      setTimeout(() => {
        suppressClick.current = false;
      }, 0);
      if (!commit || !drop) return;
      // An empty paragraph at the spot becomes the block: the insert replaces an empty block under the caret.
      editor.tf.insertNodes({ ...editor.api.create.block({ type: KEYS.p }), id: crypto.randomUUID() }, { at: [drop.index], select: true });
      insert();
    };
    const up = () => finish(true);
    const cancel = () => finish(false);
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      finish(false);
    };
    cleanup.current = () => finish(false);
    tile.addEventListener('pointermove', move);
    tile.addEventListener('pointerup', up);
    tile.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key, true);
  }, [editor]);

  const layer = state && (
    <>
      {state.line && <DropIndicator className="fixed z-50" style={{ top: state.line.top, left: state.line.left, width: state.line.width }} />}
      <DragGhost x={state.x} y={state.y} label={state.label} />
    </>
  );

  return { onPointerDown, layer, wasDragged: () => suppressClick.current };
}
