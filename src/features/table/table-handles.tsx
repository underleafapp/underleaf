import * as React from 'react';

import { deleteColumn, deleteRow, deleteTable, getCellIndices, getCellTypes, getColSpan, getRowSpan } from '@platejs/table';
import { TablePlugin } from '@platejs/table/react';
import { KEYS, type Path, type TElement, type TTableCellElement, type TTableElement, type TTableRowElement } from 'platejs';
import { useEditorPlugin, useEditorRef, useEditorSelector, useElement, useReadOnly, useSelected, type PlateEditor } from 'platejs/react';

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { TABLE_HANDLE_CLASS } from '@/components/ui/table-controls';
import { ChevronDown, GripVertical } from '@/components/ui/icons';
import { cn } from '@/lib/utils';

/**
 * A table's handles: a tab over the column the caret is in and a grip beside its row. Each opens a menu that says in
 * words what it does to that row or column. Colors, borders and the header row are in the sidebar's table settings.
 */

const ALIGNMENTS = [
  { value: undefined, label: 'Left' },
  { value: 'center', label: 'Center' },
  { value: 'right', label: 'Right' },
] as const;

/** The table's cells drawn in grid column `column`, with their paths. */
function columnCells(editor: PlateEditor, table: TTableElement, tablePath: Path, column: number): [TTableCellElement, Path][] {
  return (table.children as TTableRowElement[]).flatMap((row, rowIndex) =>
    (row.children as TTableCellElement[]).flatMap((cell, index) => {
      const { col } = getCellIndices(editor, cell);
      return column >= col && column < col + getColSpan(cell) ? [[cell, [...tablePath, rowIndex, index]] as [TTableCellElement, Path]] : [];
    }));
}

export function isHeaderRow(row: TElement): boolean {
  return row.children.length > 0 && (row.children as TElement[]).every((cell) => cell.type === KEYS.th);
}

/** Turns a row into a header (bold, repeated on every page in print) or plain cells again. */
export function setHeaderRow(editor: PlateEditor, rowPath: Path, header: boolean): void {
  const row = editor.api.node<TTableRowElement>(rowPath)?.[0];
  const type = editor.getType(header ? KEYS.th : KEYS.td);
  editor.tf.withoutNormalizing(() => {
    row?.children.forEach((_, index) => editor.tf.setNodes({ type }, { at: [...rowPath, index] }));
  });
}

function returnToText(editor: PlateEditor) {
  return (event: { preventDefault(): void }) => {
    event.preventDefault();
    editor.tf.focus();
  };
}

const isMergedCell = (cell: TTableCellElement) => getColSpan(cell) > 1 || getRowSpan(cell) > 1;

/** The tab over the column at the caret, as wide as the column. Rendered in the table's positioned wrapper. */
export function TableColumnHandle({ tableRef }: { tableRef: React.RefObject<HTMLTableElement | null> }) {
  const { editor, getOptions, tf } = useEditorPlugin(TablePlugin);
  const table = useElement<TTableElement>();
  const cellId = useEditorSelector((editor) => {
    const { selection } = editor;
    if (!selection) return undefined;
    return editor.api.above<TTableCellElement>({ at: selection.focus, match: { type: getCellTypes(editor) } })?.[0].id as string | undefined;
  }, []);
  const [open, setOpen] = React.useState(false);
  const [box, setBox] = React.useState<{ left: number; width: number; top: number; height: number; tabTop: number } | undefined>(undefined);

  React.useLayoutEffect(() => {
    const element = tableRef.current;
    if (!element || !cellId) return;
    const measure = () => {
      const cell = element.querySelector<HTMLElement>(`[data-table-cell-id="${CSS.escape(cellId)}"]`);
      const body = element.tBodies[0];
      if (!cell || !body) return setBox(undefined);
      const wrapper = element.parentElement;
      if (!wrapper) return;
      const frame = wrapper.getBoundingClientRect();
      const scale = frame.width / wrapper.offsetWidth || 1;
      const rect = cell.getBoundingClientRect();
      const rows = body.getBoundingClientRect();
      const caption = element.querySelector('caption');
      const anchorTop = caption ? caption.getBoundingClientRect().top : rows.top;
      const next = {
        left: (rect.left - frame.left) / scale,
        width: rect.width / scale,
        top: (rows.top - frame.top) / scale,
        height: rows.height / scale,
        tabTop: (anchorTop - frame.top) / scale - 17,
      };
      setBox((last) => last && last.left === next.left && last.width === next.width && last.top === next.top && last.height === next.height && last.tabTop === next.tabTop ? last : next);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    for (const col of element.querySelectorAll(':scope > colgroup > col')) observer.observe(col);
    return () => observer.disconnect();
  }, [cellId, table, tableRef]);

  if (!box || !cellId) return null;

  /** The caret's cell, found again: it may have moved since the menu opened. */
  const current = (): { path: Path; cell: TTableCellElement; tablePath: Path } | undefined => {
    const entry = editor.api.node<TTableCellElement>({ at: [], match: { id: cellId } });
    const tablePath = editor.api.findPath(table);
    return entry && tablePath ? { cell: entry[0], path: entry[1], tablePath } : undefined;
  };
  const align = (value: string | undefined) => {
    const at = current();
    if (!at) return;
    const { col } = getCellIndices(editor, at.cell);
    editor.tf.withoutNormalizing(() => {
      for (const [, path] of columnCells(editor, table, at.tablePath, col)) {
        if (value) editor.tf.setNodes({ align: value }, { at: path });
        else editor.tf.unsetNodes('align', { at: path });
      }
    });
  };
  const insert = (before: boolean) => {
    const at = current();
    if (at) tf.insert.tableColumn({ fromCell: at.path, before, select: true });
  };
  const split = () => {
    const at = current();
    if (!at || !isMergedCell(at.cell)) return;
    const start = editor.api.start(at.path);
    if (!start) return;
    editor.tf.select(start);
    tf.table.split();
  };
  const selectedCell = current()?.cell;
  const selectedAlign = selectedCell?.align as string | undefined;
  const canSplit = !getOptions().disableMerge && selectedCell && isMergedCell(selectedCell);

  return (
    <>
      {open && (
        <div
          aria-hidden
          contentEditable={false}
          className="pointer-events-none absolute z-30 bg-fill-selected print:hidden"
          style={box}
        />
      )}
      <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Column options"
            title="Column options"
            contentEditable={false}
            data-underleaf-ui
            onMouseDown={(event) => event.preventDefault()}
            className={cn(
              TABLE_HANDLE_CLASS,
              'ui-focus absolute z-40 flex h-3.5 cursor-default items-center justify-center',
              open && 'bg-fill-selected text-foreground',
            )}
            style={{ left: box.left + 1, width: Math.max(16, box.width - 2), top: box.tabTop }}
          >
            <ChevronDown className="size-3" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="min-w-48" onCloseAutoFocus={returnToText(editor)}>
          <DropdownMenuItem onSelect={() => insert(true)}>Add column before</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => insert(false)}>Add column after</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>Align</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {ALIGNMENTS.map(({ value, label }) => (
                <DropdownMenuCheckboxItem key={label} checked={(selectedAlign === 'left' ? undefined : selectedAlign) === value} closeOnClick onSelect={() => align(value)}>
                  {label}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          {canSplit && <DropdownMenuItem onSelect={split}>Split cell</DropdownMenuItem>}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => deleteColumn(editor)}>Delete column</DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => deleteTable(editor)}>Delete table</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

/** The grip beside a row: drag it to move the row, click it for the row's menu. It stays shown on the caret's row. */
export function TableRowHandle({ dragRef }: { dragRef: React.Ref<HTMLButtonElement> }) {
  const editor = useEditorRef();
  const { tf } = useEditorPlugin(TablePlugin);
  const row = useElement<TTableRowElement>();
  const active = useSelected() && !useReadOnly();
  const [open, setOpen] = React.useState(false);
  const isHeader = isHeaderRow(row);
  const path = () => editor.api.findPath(row);
  /** Puts the caret in the row, which Plate's delete works from. */
  const enter = () => {
    const at = path();
    if (at && !active) editor.tf.select(editor.api.start([...at, 0])!);
    return at;
  };
  const insert = (before: boolean) => {
    const at = path();
    if (at) tf.insert.tableRow({ fromRow: at, before, header: false, select: true });
  };
  const isFirst = open && path()?.at(-1) === 0;
  const spans = open && (row.children as TTableCellElement[]).some((cell) => getRowSpan(cell) > 1);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      <button
        ref={dragRef}
        type="button"
        aria-label="Row options, or drag to move the row"
        title="Click for options, drag to move"
        aria-haspopup="menu"
        aria-expanded={open}
        data-underleaf-ui
        className={cn(
          TABLE_HANDLE_CLASS,
          'ui-focus absolute top-1/2 left-0 z-51 flex h-6 w-3.5 -translate-y-1/2 cursor-grab items-center justify-center active:cursor-grabbing',
          'opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 group-data-[table-resizing=true]/row:opacity-0',
          active && 'opacity-100',
          open && 'bg-fill-selected text-foreground opacity-100',
        )}
        onClick={() => setOpen((shown) => !shown)}
      >
        <GripVertical className="size-3.5" />
      </button>
      {/* The menu hangs from a point of its own: a menu's trigger opens on press, which would take the drag. */}
      <DropdownMenuTrigger nativeButton={false} render={<span aria-hidden tabIndex={-1} className="pointer-events-none absolute top-1/2 left-0 h-6 w-3.5 -translate-y-1/2" />} />
      <DropdownMenuContent className="min-w-48" onCloseAutoFocus={returnToText(editor)}>
        <DropdownMenuItem disabled={isFirst && isHeader} onSelect={() => insert(true)}>Add row above</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => insert(false)}>Add row below</DropdownMenuItem>
        {isFirst && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem
              checked={isHeader}
              closeOnClick
              onSelect={() => {
                const at = path();
                if (at) setHeaderRow(editor, at, !isHeader);
              }}
            >
              Header row
            </DropdownMenuCheckboxItem>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => { if (enter()) deleteRow(editor); }}>{spans ? 'Delete rows' : 'Delete row'}</DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onSelect={() => { if (enter()) deleteTable(editor); }}>Delete table</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
