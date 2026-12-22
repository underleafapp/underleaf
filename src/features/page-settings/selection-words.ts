import { RangeApi, type TElement, type TRange } from 'platejs';
import type { PlateEditor } from 'platejs/react';

import { countWords } from './document-stats';

/** Words in the selected text, or undefined when nothing is selected. Whole blocks inside a long selection come from the counts already made. */
export function selectedWords(editor: PlateEditor): number | undefined {
  const { selection } = editor;
  if (!selection || editor.api.isCollapsed()) return undefined;
  const [start, end] = editor.api.edges(selection)!;
  const first = start.path[0]!;
  const last = end.path[0]!;
  if (first === last) return wordsInRange(editor, { anchor: start, focus: end });
  return wordsInRange(editor, { anchor: start, focus: editor.api.end([first])! })
    + countWords(editor.children.slice(first + 1, last))
    + wordsInRange(editor, { anchor: editor.api.start([last])!, focus: end });
}

/** Words in part of a block: each paragraph or cell it reaches into gives the text inside the range. */
function wordsInRange(editor: PlateEditor, range: TRange): number {
  const texts = Array.from(editor.api.nodes<TElement>({ at: range, block: true, mode: 'lowest' }), ([, path]) => {
    const inside = RangeApi.intersection(editor.api.range(path)!, range);
    return inside ? { type: 'p', children: [{ text: editor.api.string(inside) }] } : { type: 'p', children: [] };
  });
  return countWords(texts);
}
