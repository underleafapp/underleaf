import { htmlTableProperties, htmlRowProperties, htmlCellProperties } from '@underleaf/document-export/html-node-properties';
import type { Descendant, SlateEditor, TElement } from 'platejs';
import { createPlatePlugin } from 'platejs/react';
import {
  TableCellHeaderPlugin,
  TableCellPlugin,
  TablePlugin,
  TableRowPlugin,
} from '@platejs/table/react';

import {
  TableCellElement,
  TableCellHeaderElement,
  TableElement,
  TableRowElement,
} from '@/components/ui/table-node';

const CELL_TYPES = new Set(['td', 'th']);

/**
 * Cells hold blocks. A pasted HTML table gives them bare text, which the table's normalizer would wrap one
 * cell at a time, each a separate operation over the whole table (10,000 cells took over a minute). Wrapping
 * the runs of text and inline nodes before the fragment goes in does the same in one pass.
 */
export function wrapCellText(editor: Pick<SlateEditor, 'api'>, nodes: Descendant[]): Descendant[] {
  return nodes.map((node) => {
    if (!('children' in node) || !Array.isArray(node.children)) return node;
    const element = node as TElement;
    const children = wrapCellText(editor, element.children as Descendant[]);
    if (!CELL_TYPES.has(element.type)) return children === element.children ? element : { ...element, children };
    const out: Descendant[] = [];
    let run: Descendant[] = [];
    const close = () => {
      if (run.length > 0) out.push({ type: 'p', children: run } as TElement);
      run = [];
    };
    for (const child of children) {
      if ('children' in child && editor.api.isBlock(child as TElement)) {
        close();
        out.push(child);
      } else run.push(child);
    }
    close();
    return { ...element, children: out.length > 0 ? out : [{ type: 'p', children: [{ text: '' }] } as TElement] };
  });
}

const TablePastePlugin = createPlatePlugin({ key: 'tablePasteShape' }).overrideEditor(({ editor, tf: { insertFragment } }) => ({
  transforms: {
    insertFragment(fragment, options) {
      return insertFragment(wrapCellText(editor, fragment), options);
    },
  },
}));

export const TableKit = [
  TablePlugin.configure({ parsers: { html: { deserializer: { parse: ({ element }) => htmlTableProperties(element) } } } }).withComponent(TableElement),
  TableRowPlugin.configure({ parsers: { html: { deserializer: { parse: ({ element }) => htmlRowProperties(element) } } } }).withComponent(TableRowElement),
  TableCellPlugin.configure({ node: { dangerouslyAllowAttributes: [] }, parsers: { html: { deserializer: { parse: ({ element }) => htmlCellProperties(element) } } } }).withComponent(TableCellElement),
  TableCellHeaderPlugin.configure({ node: { dangerouslyAllowAttributes: [] }, parsers: { html: { deserializer: { parse: ({ element }) => htmlCellProperties(element) } } } }).withComponent(TableCellHeaderElement),
  TablePastePlugin,
];
