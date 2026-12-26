import type { PlateEditor } from 'platejs/react';
import { PathApi, type TElement } from 'platejs';

import { holdCaretUntilPainted } from '@/components/editor/hold-caret';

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
  const previousPath = PathApi.previous(path)!;
  const previous = editor.api.node(previousPath)?.[0] as { text?: unknown } | undefined;
  const text = typeof previous?.text === 'string' ? previous.text : '';
  if (text.endsWith('[')) {
    editor.tf.delete({ at: { anchor: { path: previousPath, offset: text.length - 1 }, focus: { path: previousPath, offset: text.length } } });
  }
}

function replaceInput(editor: PlateEditor, input: TElement, node: TElement | null, restoreText?: string) {
  const path = editor.api.findPath(input);
  if (!path) return;
  // Merge into the batch that opened the picker, so one undo removes the
  // inserted node instead of bringing the picker back.
  editor.tf.withMerging(() => {
    editor.tf.withoutNormalizing(() => {
      if (node && input.trigger === '@') removeOpeningBracket(editor, path);
      const point = restoreText ? editor.api.before(path) : undefined;
      editor.tf.removeNodes({ at: path });
      if (node) editor.tf.insertNodes(node, { at: path, select: true });
      else if (restoreText && point) editor.tf.insertText(restoreText, { at: point });
    });
  });
  // The caret goes after the new reference: on it, it had nowhere to be drawn and the next keys went to the top of
  // the document.
  const after = node ? editor.api.after(path) : undefined;
  if (after) editor.tf.select(after);
  editor.tf.focus();
  if (after) holdCaretUntilPainted(editor);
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

interface CiteHit {
  path: number[];
  keys: string[];
}

/** Every `cite` node (at any depth: tables, lists, footnotes, callouts) that cites `key`. */
export function findCitesOf(children: unknown, key: string): CiteHit[] {
  const hits: CiteHit[] = [];
  const walk = (nodes: unknown, base: number[]) => {
    if (!Array.isArray(nodes)) return;
    nodes.forEach((node, index) => {
      if (!node || typeof node !== 'object') return;
      const record = node as { type?: unknown; keys?: unknown; children?: unknown };
      const path = [...base, index];
      if (record.type === 'cite' && Array.isArray(record.keys) && record.keys.includes(key)) hits.push({ path, keys: record.keys as string[] });
      walk(record.children, path);
    });
  };
  walk(children, []);
  return hits;
}

/**
 * Rename a citation key everywhere in one history step, so citations keep
 * resolving after a bibliography entry's key changes. `apply` writes the
 * bibliography itself inside the same batch.
 */
export function renameCiteKey(editor: PlateEditor, from: string, to: string, apply: () => void) {
  const hits = findCitesOf(editor.children, from);
  editor.tf.withoutNormalizing(() => {
    apply();
    for (const hit of hits) {
      const keys = hit.keys.map((key) => (key === from ? to : key));
      editor.tf.setNodes({ keys: keys.filter((key, index) => keys.indexOf(key) === index) } as Partial<TElement>, { at: hit.path });
    }
  });
  return hits.length;
}
