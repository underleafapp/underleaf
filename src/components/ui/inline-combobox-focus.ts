import type * as React from 'react';
import type { UseComboboxInputResult } from '@platejs/combobox/react';
import type { useEditorRef } from 'platejs/react';

/**
 * Give keyboard focus back to the editor once the menu's input is gone.
 * Slate still counts itself focused while the input (its own child) has
 * focus, so its `focus()` is a no-op and focus would fall to the page body.
 */
export function restoreEditorFocus(editor: ReturnType<typeof useEditorRef>) {
  let frames = 0;
  const tick = () => {
    const root = editor.api.toDOMNode(editor);
    if (!root) return;
    const active = document.activeElement;
    if (!active || active === document.body || !active.isConnected) {
      // Plate's focus moves the browser's caret to the editor's selection; a bare DOM focus leaves it where it was.
      try { editor.tf.focus(); } catch { root.focus({ preventScroll: true }); }
      // Slate may still count itself focused (the input was its child) and skip the focus: reset it.
      if (document.activeElement !== root) {
        try { editor.tf.blur(); editor.tf.focus(); } catch { root.focus({ preventScroll: true }); }
      }
    }
    // The input can stay mounted, and its removal can drop focus, for a few frames after it closes: keep watching.
    const settled = document.activeElement === root && frames >= 3;
    if (!settled && frames++ < 20) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/**
 * Plate reads "caret at the start" from state that trails a fast keypress, so a quick Backspace or
 * ArrowLeft past the trigger was ignored. Read the input's own caret instead; true when it closed the menu.
 */
export function cancelAtStart(event: React.KeyboardEvent<HTMLInputElement>, cancelInput: UseComboboxInputResult['cancelInput']): boolean {
  const input = event.currentTarget;
  const atStart = input.selectionStart === 0 && input.selectionEnd === 0;
  const plain = !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey;
  if (!atStart || !plain || (event.key !== 'Backspace' && event.key !== 'ArrowLeft')) return false;
  event.preventDefault();
  cancelInput(event.key === 'Backspace' ? 'backspace' : 'arrowLeft', true);
  return true;
}
