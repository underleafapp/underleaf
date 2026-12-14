import * as React from 'react';

/** When the pointer last really moved (ms, `performance.now()`). */
let movedAt = -Infinity;
let guarding = false;

/**
 * Only a pointer that moves takes a menu's highlight, as in a system menu. Chrome sends mouse events when rows move
 * under a pointer that stays still (the menu opening under it, rows filtered as you type); those must not take the
 * highlight from the row the arrow keys or typing chose, or Enter picks the wrong row. They are stopped at the
 * document, before React (which listens below it) hands them to the menu.
 */
function guardStillPointer() {
  if (guarding || typeof document === 'undefined') return;
  guarding = true;
  const inMenu = (event: Event) => event.target instanceof Element && event.target.closest('.native-menu') !== null;
  const onMove = (event: Event) => {
    const { movementX, movementY } = event as MouseEvent;
    if (movementX !== 0 || movementY !== 0) movedAt = performance.now();
    else if (inMenu(event)) event.stopPropagation();
  };
  const onOver = (event: Event) => {
    if (performance.now() - movedAt > 100 && inMenu(event)) event.stopPropagation();
  };
  for (const type of ['mousemove', 'pointermove']) document.addEventListener(type, onMove, { capture: true });
  for (const type of ['mouseover', 'pointerover']) document.addEventListener(type, onOver, { capture: true });
}

/**
 * A page-drawn menu (`native-menu`) that behaves as a system menu does: one highlight that only a moving pointer or
 * the keys move, and, when it has to scroll, an end on a whole row, never on half of one (its height stops at the
 * last `[role="option"]` row that fits under its CSS `max-height`).
 */
export function useNativeMenu<T extends HTMLElement>(): React.RefObject<T | null> {
  const ref = React.useRef<T>(null);
  React.useEffect(guardStillPointer, []);
  React.useLayoutEffect(() => {
    const popup = ref.current;
    if (!popup) return;
    popup.style.maxHeight = '';
    const style = getComputedStyle(popup);
    const limit = parseFloat(style.maxHeight);
    if (!Number.isFinite(limit) || popup.scrollHeight <= limit) return;
    const padding = parseFloat(style.paddingBottom) || 0;
    const top = popup.getBoundingClientRect().top - popup.scrollTop;
    let fit = 0;
    for (const row of popup.querySelectorAll<HTMLElement>('[role="option"]')) {
      const bottom = row.getBoundingClientRect().bottom - top + padding;
      if (bottom <= limit) fit = Math.max(fit, bottom);
    }
    if (fit > 0) popup.style.maxHeight = `${Math.floor(fit)}px`;
  });
  return ref;
}
