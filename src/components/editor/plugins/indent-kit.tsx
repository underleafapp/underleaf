import { IndentPlugin } from '@platejs/indent/react';
import { getNextTableCell, getPreviousTableCell, getTableEntries } from '@platejs/table';
import { TablePlugin } from '@platejs/table/react';
import { KEYS } from 'platejs';
import { createPlatePlugin } from 'platejs/react';

export const INDENT_TARGETS = [
    ...KEYS.heading,
    KEYS.p,
    KEYS.blockquote,
    KEYS.codeBlock,
    KEYS.toggle,
    KEYS.img,
];

/**
 * Tab in a table moves between cells, and past the last cell starts a new
 * row. It sits after the indent plugin, which would otherwise take the key
 * first and indent the cell's paragraph. Tab never moves focus out of the
 * page either, as in any word processor: Shift+Tab on a block that cannot be
 * outdented does nothing rather than jump to the header's buttons.
 */
const TableTabPlugin = createPlatePlugin({ key: 'tableTab' }).overrideEditor(
  ({ editor, tf: { tab } }) => ({
    transforms: {
      tab: (options) => {
        const entries = editor.selection ? getTableEntries(editor) : undefined;
        if (!entries) { tab(options); return true; }
        const { cell, row } = entries;
        const target = options.reverse
          ? getPreviousTableCell(editor, cell, cell[1], row)
          : getNextTableCell(editor, cell, cell[1], row);
        if (target) {
          editor.tf.select(target[1]);
        } else if (!options.reverse) {
          editor.getTransforms(TablePlugin).insert.tableRow({ header: false, select: true });
        }
        return true;
      },
    },
  })
);

export const IndentKit = [
  IndentPlugin.configure({
    inject: {
      targetPlugins: INDENT_TARGETS,
    },
    options: {
      offset: 24,
    },
  }),
  TableTabPlugin,
];
