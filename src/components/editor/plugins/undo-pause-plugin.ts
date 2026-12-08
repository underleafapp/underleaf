import { createPlatePlugin } from 'platejs/react';

/** A pause this long in typing starts a new undo step. */
export const UNDO_PAUSE_MS = 700;

/**
 * Slate's history merges every run of typing into one undo step, however long
 * the pauses are. A pause in typing now closes the step, so Undo takes back
 * the last thing typed rather than the whole paragraph.
 */
export const UndoPausePlugin = createPlatePlugin({ key: 'undoPause' }).overrideEditor(({ editor, tf: { apply } }) => {
  let lastTyped = 0;
  return {
    transforms: {
      apply(operation) {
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
