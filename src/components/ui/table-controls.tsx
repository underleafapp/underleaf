import * as React from 'react';
import { TablePlugin, useTableMergeState } from '@platejs/table/react';
import type { TTableElement, TTableRowElement } from 'platejs';
import { useEditorPlugin, useEditorRef, useElement, useFocusedLast, useSelected } from 'platejs/react';
import { useTableResizeContext } from '@/features/table/table-resize';
import { TABLE_MULTI_SELECTION_TOOLBAR_DELAY_MS } from '@/features/table/table-layout';
import { useSelectedCellIds } from './table-selection';
import {
  CombineIcon,
  PlusIcon,
  SquareSplitHorizontalIcon,
} from "@/components/ui/icons";
import { UNDERLEAF_EDITOR_SCROLL_ATTRIBUTE } from '@/components/editor/plugins/block-selection-kit';

import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

import {
  Toolbar,
  ToolbarButton,
} from './toolbar';

/** Several cells selected: a small bar under the table that says what can be done to them together. */
export function SelectedCellsBar({ children }: { children: React.ReactElement }) {
  const editor = useEditorRef();
  const { tf } = useEditorPlugin(TablePlugin);
  const selectedCellCount = useSelectedCellIds()?.length ?? 0;
  const focused = useFocusedLast();
  const selected = useSelected();
  const pending = focused && selected && selectedCellCount > 1;
  const { canMerge, canSplit } = useTableMergeState();
  const [ready, setReady] = React.useState(false);

  React.useEffect(() => {
    if (!pending) return;
    // Not while the cells are still being dragged over.
    const timer = window.setTimeout(() => setReady(true), TABLE_MULTI_SELECTION_TOOLBAR_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      setReady(false);
    };
  }, [pending]);

  const open = ready && pending && (canMerge || canSplit);
  // Inside the editor's scroll area, so it never covers the header.
  const boundary = open ? editor.api.toDOMNode(editor)?.closest<HTMLElement>(`[${UNDERLEAF_EDITOR_SCROLL_ATTRIBUTE}]`) ?? undefined : undefined;
  const keepSelection = (event: React.MouseEvent) => event.preventDefault();

  return (
    <Popover open={open} modal={false}>
      <PopoverAnchor asChild>{children}</PopoverAnchor>
      <PopoverContent
        asChild
        align="start"
        // The selection toolbar is above the selected cells.
        side="bottom"
        sideOffset={6}
        collisionAvoidance={TABLE_TOOLBAR_COLLISION}
        collisionBoundary={boundary}
        collisionPadding={8}
        onOpenAutoFocus={(e) => e.preventDefault()}
        contentEditable={false}
        className="native-toolbar flex w-auto flex-row items-center p-[3px] print:hidden"
      >
        <Toolbar aria-label="Selected cells" contentEditable={false}>
          {canMerge && <ToolbarButton onClick={() => tf.table.merge()} onMouseDown={keepSelection}><CombineIcon />Merge cells</ToolbarButton>}
          {canSplit && <ToolbarButton onClick={() => tf.table.split()} onMouseDown={keepSelection}><SquareSplitHorizontalIcon />Split cell</ToolbarButton>}
        </Toolbar>
      </PopoverContent>
    </Popover>
  );
}

const TABLE_TOOLBAR_COLLISION = { side: 'shift', align: 'shift', fallbackAxisSide: 'none' } as const;

/** The "+" bars under and beside a table: one more row, one more column. */
export function TableAppendControls() {
  const editor = useEditorRef();
  const { tf } = useEditorPlugin(TablePlugin);
  const element = useElement<TTableElement>();

  const append = (kind: 'row' | 'column') => {
    const tablePath = editor.api.findPath(element);
    const rowCount = element.children.length;
    if (!tablePath || rowCount === 0) return;
    if (kind === 'row') {
      tf.insert.tableRow({ fromRow: [...tablePath, rowCount - 1], header: false, select: true });
      return;
    }
    const firstRow = element.children[0] as TTableRowElement;
    tf.insert.tableColumn({
      fromCell: [...tablePath, 0, firstRow.children.length - 1],
      select: true,
    });
  };
  const barClassName =
    'absolute z-40 flex items-center justify-center rounded-md bg-muted/70 text-muted-foreground opacity-0 transition-opacity duration-100 hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 group-hover/table:opacity-100 group-data-[table-active]/table:opacity-100 print:hidden';

  return (
    <>
      <button
        type="button"
        aria-label="Add row"
        title="Add row"
        contentEditable={false}
        data-underleaf-ui
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => append('row')}
        className={cn(barClassName, 'top-[calc(100%+4px)] right-0 left-2 h-4 cursor-pointer')}
      >
        <PlusIcon className="size-3" />
      </button>
      <button
        type="button"
        aria-label="Add column"
        title="Add column"
        contentEditable={false}
        data-underleaf-ui
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => append('column')}
        className={cn(barClassName, 'top-0 bottom-0 left-[calc(100%+4px)] w-4 cursor-pointer')}
      >
        <PlusIcon className="size-3" />
      </button>
    </>
  );
}

export const TableCellResizeControls = React.memo(function TableCellResizeControls({
  colIndex,
  firstColumn,
  rowIndex,
}: {
  colIndex: number;
  firstColumn: boolean;
  rowIndex: number;
}) {
  const {
    clearResizePreview,
    columnCount,
    disableMarginLeft,
    setResizePreview,
    startResize,
  } = useTableResizeContext();
  const isLeftHandle = firstColumn && !disableMarginLeft;
  const handleProps = (direction: 'right' | 'bottom' | 'left') => {
    const handle = { colIndex, direction, handleKey: `${direction}:${rowIndex}:${colIndex}`, rowIndex };
    return {
      'data-underleaf-ui': true,
      onPointerEnter: (event: React.PointerEvent<HTMLDivElement>) => setResizePreview(event, handle),
      onPointerLeave: () => clearResizePreview(handle.handleKey),
      onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => startResize(event, handle),
    };
  };

  return (
    <div
      className="group/resize pointer-events-none absolute inset-0 z-30 select-none"
      contentEditable={false}
      suppressContentEditableWarning={true}
    >
      {colIndex < columnCount - 1 && (
        <div
          className="-right-1 pointer-events-auto absolute inset-y-0 z-40 w-2 cursor-col-resize touch-none"
          {...handleProps('right')}
        />
      )}
      <div
        className="-bottom-1 pointer-events-auto absolute inset-x-1 z-40 h-2 cursor-row-resize touch-none"
        {...handleProps('bottom')}
      />
      {isLeftHandle && (
        <div
          className="-left-1 pointer-events-auto absolute top-0 z-40 h-full w-2 cursor-col-resize touch-none"
          {...handleProps('left')}
        />
      )}
    </div>
  );
});

TableCellResizeControls.displayName = 'TableCellResizeControls';
