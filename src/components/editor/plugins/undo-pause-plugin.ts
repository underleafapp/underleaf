import { createPlatePlugin } from 'platejs/react';

/** A pause this long in typing starts a new undo step. */
export const UNDO_PAUSE_MS = 700;

/**
 * Slate's history merges every run of typing into one undo step, however long
 * the pauses are. A pause in typing now closes the step, so Undo takes back
 * the last thing typed rather than the whole paragraph.
 *
 * Typing in an equation's box sets the node's `texExpression` once per key;
 * those are merged the same way, so Undo takes back a run of typing in the
 * box, not one character.
 */
export const UndoPausePlugin = createPlatePlugin({ key: 'undoPause' }).overrideEditor(({ editor, tf: { apply } }) => {
  let lastTyped = 0;
  let lastEquation: { path: string; at: number } | null = null;
  return {
    transforms: {
      apply(operation) {
        if (operation.type === 'set_node' && Object.keys(operation.newProperties).every((key) => key === 'texExpression') && 'texExpression' in operation.newProperties) {
          const now = Date.now();
          const path = operation.path.join(',');
          const same = lastEquation !== null && lastEquation.path === path && now - lastEquation.at <= UNDO_PAUSE_MS;
          lastEquation = { path, at: now };
          if (same) editor.tf.withMerging(() => apply(operation));
          else apply(operation);
          return;
        }
        if (operation.type !== 'insert_text' && operation.type !== 'remove_text') return apply(operation);
        const now = Date.now();
        const paused = lastTyped !== 0 && now - lastTyped > UNDO_PAUSE_MS;
        lastTyped = now;
        if (paused) editor.tf.withNewBatch(() => apply(operation));
        else apply(operation);
      },
    },
  };
});
