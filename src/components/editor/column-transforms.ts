import type { Path, TElement } from 'platejs';
import type { PlateEditor } from 'platejs/react';

import { KEYS, NodeApi } from 'platejs';

/**
 * Turns a side-by-side block back into ordinary blocks, left column first. Empty paragraphs (an
 * unused column) are dropped, but at least one block is always left so the caret has somewhere
 * to go.
 */
export function unwrapColumnGroup(editor: PlateEditor, at: Path) {
  const entry = editor.api.node<TElement>(at);
  if (!entry) return;
  const [group] = entry;
  const blocks = group.children.flatMap((column) =>
    'children' in column ? (column.children as TElement[]) : []
  );
  const kept = blocks.filter((block) => !isEmptyParagraph(editor, block));
  const nodes = kept.length > 0 ? kept : [editor.api.create.block()];

  editor.tf.withoutNormalizing(() => {
    editor.tf.removeNodes({ at });
    editor.tf.insertNodes(nodes, { at });
  });
  editor.tf.select(editor.api.start(at));
}

function isEmptyParagraph(editor: PlateEditor, block: TElement) {
  return block.type === editor.getType(KEYS.p) && NodeApi.string(block) === '';
}
