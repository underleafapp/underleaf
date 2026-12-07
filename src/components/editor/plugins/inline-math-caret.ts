import { KEYS, type SlateEditor } from 'platejs';

/** Moves the caret out of the inline equation at the selection, to just after it. */
export function leaveCaretAfterInlineEquation(editor: SlateEditor): void {
  const equation = editor.api.above({
    match: { type: editor.getType(KEYS.inlineEquation) },
  });
  if (!equation) return;
  const after = editor.api.after(equation[1]);
  if (after) editor.tf.select(after);
}
