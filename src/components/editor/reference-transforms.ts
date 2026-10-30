import type { PlateEditor } from 'platejs/react';
import { PathApi, type TElement } from 'platejs';

/** Transient inline node that hosts the reference or citation picker. Never persisted. */
export const REFERENCE_INPUT = 'reference_input';

export type ReferencePickerMode = 'ref' | 'cite';

/** Open the picker at the cursor (the `/` commands). */
export function openReferencePicker(editor: PlateEditor, mode: ReferencePickerMode) {
  editor.tf.insertNodes({ type: REFERENCE_INPUT, mode, children: [{ text: '' }] } as TElement, { select: true });
}

/** `[@` leaves its `[` in the text; a completed citation replaces it. */
function removeOpeningBracket(editor: PlateEditor, path: number[]) {
  if (path[path.length - 1] === 0) return;
  const previousPath = PathApi.previous(path);
  const previous = previousPath ? (editor.api.node(previousPath)?.[0] as { text?: unknown } | undefined) : undefined;
  const text = typeof previous?.text === 'string' ? previous.text : '';
  if (previousPath && text.endsWith('[')) {
    editor.tf.delete({ at: { anchor: { path: previousPath, offset: text.length - 1 }, focus: { path: previousPath, offset: text.length } } });
  }
}

function replaceInput(editor: PlateEditor, input: TElement, node: TElement | null, restoreText?: string) {
  const path = editor.api.findPath(input);
  if (!path) return;
  editor.tf.withoutNormalizing(() => {
    if (node && input.trigger === '@') removeOpeningBracket(editor, path);
    const point = restoreText ? editor.api.before(path) : undefined;
    editor.tf.removeNodes({ at: path });
    if (node) editor.tf.insertNodes(node, { at: path, select: true });
    else if (restoreText && point) editor.tf.insertText(restoreText, { at: point });
  });
  editor.tf.focus();
}

export function insertRef(editor: PlateEditor, input: TElement, target: string, numberOnly = false) {
  replaceInput(editor, input, { type: 'ref', target, ...(numberOnly ? { form: 'number' } : {}), children: [{ text: '' }] } as TElement);
}

export function insertCite(editor: PlateEditor, input: TElement, options: { keys: string[]; locator?: string; prose?: boolean }) {
  const locator = options.locator?.trim();
  replaceInput(editor, input, {
    type: 'cite',
    keys: options.keys,
    ...(locator ? { locator } : {}),
    ...(options.prose ? { form: 'prose' } : {}),
    children: [{ text: '' }],
  } as TElement);
}

/** Close the picker without inserting. A typed trigger (`[@`) comes back as the text the user typed. */
export function cancelReferencePicker(editor: PlateEditor, input: TElement, query: string, restore: boolean) {
  const trigger = typeof input.trigger === 'string' ? input.trigger : '';
  replaceInput(editor, input, null, restore && trigger ? `${trigger}${query}` : undefined);
}
