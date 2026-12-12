import * as React from 'react';

import { TablePlugin } from '@platejs/table/react';
import { createPlatePlugin, useEditorRef, type PlateEditor } from 'platejs/react';

/**
 * The ids of the table cells a selection spans, computed once per editor change
 * and shared by every table. Plate's `useTableSelectionDom` and our floating
 * toolbar each held an editor selector per table, so a document with 30 tables
 * ran 60 selectors on every keystroke.
 */

type Ids = readonly string[] | null;

const listeners = new WeakMap<object, Set<() => void>>();
const current = new WeakMap<object, Ids>();

function sameIds(a: Ids, b: Ids): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let at = 0; at < a.length; at += 1) if (a[at] !== b[at]) return false;
  return true;
}

function read(editor: PlateEditor): Ids {
  const ids = editor.getApi(TablePlugin).table?.getSelectedCellIds?.() ?? null;
  return ids && ids.length > 0 ? ids : null;
}

function notifySelectedCells(editor: PlateEditor): void {
  const next = read(editor);
  if (current.has(editor) && sameIds(current.get(editor) ?? null, next)) return;
  current.set(editor, next);
  for (const listener of listeners.get(editor) ?? []) listener();
}

export const TableSelectionPlugin = createPlatePlugin({
  key: 'ulTableSelection',
  handlers: { onChange: ({ editor }) => notifySelectedCells(editor) },
});

export function useSelectedCellIds(): Ids {
  const editor = useEditorRef();
  const subscribe = React.useCallback((listener: () => void) => {
    let set = listeners.get(editor);
    if (!set) listeners.set(editor, (set = new Set()));
    set.add(listener);
    return () => { set.delete(listener); };
  }, [editor]);
  const snapshot = () => {
    if (!current.has(editor)) current.set(editor, read(editor));
    return current.get(editor) ?? null;
  };
  return React.useSyncExternalStore(subscribe, snapshot, snapshot);
}

const SELECTED = 'data-table-cell-selected';
const SELECTING = 'data-table-selecting';

function cellElement(table: HTMLElement, id: string): Element | null {
  return table.querySelector(`[data-table-cell-id="${CSS.escape(id)}"]`);
}

/** Plate's `useTableSelectionDom` on the shared ids: marks this table's selected cells in the DOM without re-rendering them. */
export function useTableSelectionDom(tableRef: React.RefObject<HTMLTableElement | null>): void {
  const ids = useSelectedCellIds();
  const previous = React.useRef<{ table: HTMLElement | null; ids: Ids; marked: readonly Element[] }>({ table: null, ids: null, marked: [] });
  React.useLayoutEffect(() => {
    const table = tableRef.current;
    if (!table || (previous.current.table === table && sameIds(previous.current.ids, ids))) return;
    for (const cell of previous.current.marked) cell.removeAttribute(SELECTED);
    const marked: Element[] = [];
    for (const id of ids ?? []) {
      const cell = cellElement(table, id);
      if (!cell) continue;
      cell.setAttribute(SELECTED, 'true');
      marked.push(cell);
    }
    if (ids) table.setAttribute(SELECTING, 'true');
    else table.removeAttribute(SELECTING);
    previous.current = { table, ids, marked };
  });
}
