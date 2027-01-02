import { SelectedCellsBar, TableAppendControls, TableCellResizeControls } from './table-controls';
import { TableResizeContext, useTableResizeController } from '@/features/table/table-resize';
import { isHeaderRow, TableColumnHandle, TableRowHandle } from '@/features/table/table-handles';
import { TableCaption } from './table-caption';
import { cellBorderStyles } from '@underleaf/document-export/html-node-properties';
import { tableColumnFractions } from '@underleaf/document-export/table-widths';
import * as React from 'react';
import { useTableSelectionDom } from '@/components/ui/table-selection';

import { useDraggable, useDropLine } from '@platejs/dnd';
import {
  BlockSelectionPlugin,
  useBlockSelected,
} from '@platejs/selection/react';
import {
  getTableColumnCount,
} from '@platejs/table';
import {
  TablePlugin,
  TableProvider,
  useCellIndices,
  useTableCellBorders,
  useTableElement,
  useTableValue,
} from '@platejs/table/react';
import {
  type TElement,
  type TTableCellElement,
  type TTableElement,
  type TTableRowElement,
  KEYS,
  PathApi,
} from 'platejs';
import {
  type PlateElementProps,
  PlateElement,
  useComposedRef,
  useEditorPlugin,
  useEditorRef,
  useElementSelector,
  usePluginOption,
  useReadOnly,
  useSelected,
  withHOC,
} from 'platejs/react';
import { cn } from '@/lib/utils';

import { useLongestWords } from '@/features/table/longest-words';
import {
  TABLE_CONTROL_COLUMN_WIDTH,
  TABLE_DEFERRED_COLUMN_RESIZE_CELL_COUNT,
  fitColumnWidths,
  shouldDeferTableColumnResize,
} from '@/features/table/table-layout';

import { blockSelectionVariants } from './block-selection';

export const TableElement = withHOC(
  TableProvider,
  function TableElement({
    children,
    ...props
  }: PlateElementProps<TTableElement>) {
    const readOnly = useReadOnly();
    const isSelectionAreaVisible = usePluginOption(
      BlockSelectionPlugin,
      'isSelectionAreaVisible'
    );
    const hasControls = !readOnly && !isSelectionAreaVisible;
    const { marginLeft, props: tableProps } = useTableElement();
    const columnCount = React.useMemo(() => getTableColumnCount(props.element), [props.element]);
    const overrides = useTableValue('colSizeOverrides');
    const colSizes = Array.from({ length: columnCount }, (_, index) => overrides.get?.(index) ?? props.element.colSizes?.[index]);
    const controlColumnWidth = hasControls ? TABLE_CONTROL_COLUMN_WIDTH : 0;
    const dragIndicatorRef = React.useRef<HTMLDivElement>(null);
    const hoverIndicatorRef = React.useRef<HTMLDivElement>(null);
    const deferColumnResize = shouldDeferTableColumnResize(
      columnCount,
      props.element.children.length,
      TABLE_DEFERRED_COLUMN_RESIZE_CELL_COUNT
    );
    const tablePath = useElementSelector(([, path]) => path, [], {
      key: KEYS.table,
    });
    const tableRef = React.useRef<HTMLTableElement>(null);
    const wrapperRef = React.useRef<HTMLDivElement>(null);
    useTableSelectionDom(tableRef);
    const resizeController = useTableResizeController({
      columnCount,
      deferColumnResize,
      dragIndicatorRef,
      hoverIndicatorRef,
      marginLeft,
      tablePath,
      tableRef,
      wrapperRef,
    });
    // Let the browser size automatic columns from their contents. Once a
    // divider is dragged, the saved proportions take over at every page width,
    // widened just enough to keep whole words intact when wider columns can share space.
    const fractions = tableColumnFractions(colSizes, columnCount);
    const isAutoLayout = fractions.length === 0;
    const availableWidth = useAvailableTableWidth(wrapperRef, controlColumnWidth);
    const longestWords = useLongestWords(tableRef, props.element, columnCount, isAutoLayout || overrides.size > 0);
    const columnWidths = React.useMemo(
      () => (isAutoLayout || availableWidth <= 0
        ? []
        : fitColumnWidths(fractions.map((fraction) => fraction * availableWidth), overrides.size > 0 ? [] : longestWords)),
      [availableWidth, fractions, isAutoLayout, longestWords, overrides.size],
    );

    // A table with hand-set cell borders or backgrounds keeps them instead of the theme's rules, as print does.
    const styled = React.useMemo(() => (props.element.children ?? []).some((row) => {
      const cells = (row as { children?: unknown[] }).children;
      return Array.isArray(cells) && cells.some((cell) => {
        const record = cell as Record<string, unknown>;
        return Boolean(record.background || record.borders);
      });
    }), [props.element.children]);
    const isSelectingTable = useBlockSelected(props.element.id as string);
    // The caret is somewhere in this table: its cells and "+" bars show.
    const isActive = useSelected() && !readOnly;

    const content = (
      <PlateElement
        {...props}
        className={cn(
          'overflow-x-auto py-5',
          hasControls && '-ml-2 *:data-[slot=block-selection]:left-2'
        )}
        attributes={{ ...props.attributes, 'data-table-controls': hasControls || undefined, 'data-wide-table': columnCount > 3 ? '' : undefined }}
        style={{ paddingLeft: marginLeft }}
      >
        <TableResizeContext.Provider value={resizeController}>
          <div
            ref={wrapperRef}
            className="group/table relative w-full"
            data-table-active={isActive || undefined}
            style={{ '--table-readable-width': `${columnCount * 4.75}rem` } as React.CSSProperties}
          >
            <div
              ref={dragIndicatorRef}
              className="pointer-events-none absolute z-36 hidden bg-ring data-[axis=x]:inset-y-0 data-[axis=x]:w-px data-[axis=y]:inset-x-0 data-[axis=y]:h-px"
              contentEditable={false}
              data-underleaf-ui
            />
            <div
              ref={hoverIndicatorRef}
              className="pointer-events-none absolute z-35 hidden bg-ring/60 data-[axis=x]:inset-y-0 data-[axis=x]:w-px data-[axis=y]:inset-x-0 data-[axis=y]:h-px"
              contentEditable={false}
              data-underleaf-ui
            />
            <table
              ref={tableRef}
              className={cn(
                'table h-px w-full border-collapse',
                isAutoLayout ? 'table-auto' : 'table-fixed',
                'data-[table-selecting=true]:[&_*::selection]:!bg-transparent',
                'data-[table-selecting=true]:[&_*::selection]:!text-inherit',
                'data-[table-selecting=true]:[&_*::-moz-selection]:!bg-transparent',
                'data-[table-selecting=true]:[&_*::-moz-selection]:!text-inherit',
                'data-[table-selecting=true]:[&_*]:!caret-transparent'
              )}
              {...tableProps}
              {...(styled ? { 'data-styled': '' } : {})}
            >
              <TableCaption readOnly={readOnly} />
              <colgroup>
                {hasControls && <col style={{ width: controlColumnWidth }} />}
                {colSizes.map((_, index) => <col key={index} data-table-column="" style={isAutoLayout ? undefined : { width: columnWidths[index] ?? fractions[index]! * availableWidth }} />)}
              </colgroup>
              <tbody>{children}</tbody>
            </table>

            {hasControls && <TableAppendControls />}
            {hasControls && isActive && <TableColumnHandle tableRef={tableRef} />}

            {isSelectingTable && (
              <div
                className={blockSelectionVariants()}
                contentEditable={false}
              />
            )}
          </div>
        </TableResizeContext.Provider>
      </PlateElement>
    );

    if (readOnly) {
      return content;
    }

    return <SelectedCellsBar>{content}</SelectedCellsBar>;
  }
);

/** How wide the data tracks may be, after accounting for the row-handle gutter. */
function useAvailableTableWidth(
  wrapperRef: React.RefObject<HTMLDivElement | null>,
  controlColumnWidth: number
): number {
  const [width, setWidth] = React.useState(0);

  React.useLayoutEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper || typeof ResizeObserver === 'undefined') return;
    const read = () => {
      const next = Math.max(0, wrapper.clientWidth - controlColumnWidth);
      setWidth((current) => (Math.abs(current - next) < 0.5 ? current : next));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(wrapper);
    return () => observer.disconnect();
  }, [controlColumnWidth, wrapperRef]);

  return width;
}

export function TableRowElement({
  children,
  ...props
}: PlateElementProps<TTableRowElement>) {
  const { element } = props;
  const readOnly = useReadOnly();
  const editor = useEditorRef();
  const rowIndex = useElementSelector(([, path]) => path.at(-1) as number, [], {
    key: KEYS.tr,
  });
  const rowSize = useElementSelector(
    ([node]) => (node as TTableRowElement).size,
    [],
    {
      key: KEYS.tr,
    }
  );
  const rowSizeOverrides = useTableValue('rowSizeOverrides');
  const rowMinHeight = rowSizeOverrides.get?.(rowIndex) ?? rowSize;
  const isSelectionAreaVisible = usePluginOption(
    BlockSelectionPlugin,
    'isSelectionAreaVisible'
  );
  const hasControls = !readOnly && !isSelectionAreaVisible;

  const { isDragging, nodeRef, previewRef, handleRef } = useDraggable({
    element,
    type: element.type,
    canDropNode: ({ dragEntry, dropEntry }) =>
      !!dragEntry &&
      PathApi.equals(
        PathApi.parent(dragEntry[1]),
        PathApi.parent(dropEntry[1])
      ) &&
      !isHeaderRow(dragEntry[0]) &&
      !isHeaderRow(dropEntry[0]),
    onDropHandler: (_, { dragItem }) => {
      const dragElement = (dragItem as { element: TElement }).element;

      if (dragElement) {
        editor.tf.select(dragElement);
      }
    },
  });

  return (
    <PlateElement
      {...props}
      ref={useComposedRef(props.ref, previewRef, nodeRef)}
      as="tr"
      className={cn('group/row relative', isDragging && 'opacity-50')}
      style={
        {
          ...props.style,
          '--tableRowMinHeight': rowMinHeight ? `${rowMinHeight}px` : undefined,
        } as React.CSSProperties
      }
    >
      {hasControls && (
        <td
          role="presentation"
          className="w-2 select-none p-0"
          contentEditable={false}
        >
          <TableRowHandle dragRef={handleRef} />
          <RowDropLine />
        </td>
      )}

      {children}
    </PlateElement>
  );
}

function useTableCellPresentation(element: TTableCellElement) {
  const { api } = useEditorPlugin(TablePlugin);
  const borders = useTableCellBorders({ element });
  const { col, row } = useCellIndices();

  const colSpan = api.table.getColSpan(element);
  const rowSpan = api.table.getRowSpan(element);
  return {
    borders,
    colIndex: col + colSpan - 1,
    firstColumn: col === 0,
    colSpan,
    rowIndex: row + rowSpan - 1,
    rowSpan,
  };
}

function RowDropLine() {
  const { dropLine } = useDropLine();

  if (!dropLine) return null;

  return (
    <div
      className={cn(
        'absolute inset-x-0 left-2 z-50 h-0.5 bg-brand/50',
        dropLine === 'top' ? '-top-px' : '-bottom-px'
      )}
    />
  );
}

export function TableCellElement({
  isHeader,
  ...props
}: PlateElementProps<TTableCellElement> & {
  isHeader?: boolean;
}) {
  const readOnly = useReadOnly();
  const element = props.element;

  const tableId = useElementSelector(([node]) => node.id as string, [], {
    key: KEYS.table,
  });
  const rowId = useElementSelector(([node]) => node.id as string, [], {
    key: KEYS.tr,
  });
  const isSelectingTable = useBlockSelected(tableId);
  const isSelectingRow = useBlockSelected(rowId) || isSelectingTable;
  const isSelectionAreaVisible = usePluginOption(
    BlockSelectionPlugin,
    'isSelectionAreaVisible'
  );

  const { borders, colIndex, colSpan, firstColumn, rowIndex, rowSpan } =
    useTableCellPresentation(element);

  return (
    <PlateElement
      {...props}
      as={isHeader ? 'th' : 'td'}
      className={cn(
        'relative h-full overflow-visible border-none p-0',
        // Cells take the page's own background so tables sit flat in both themes.
        element.background ? 'bg-(--cellBackground)' : 'bg-transparent',
        isHeader && 'text-left *:m-0',
        'before:size-full',
        'data-[table-cell-selected=true]:before:z-10',
        'data-[table-cell-selected=true]:before:bg-fill-selected',
        "before:pointer-events-none before:absolute before:box-border before:select-none before:content-['']",
        borders.bottom?.size && 'before:border-b before:border-b-border',
        borders.right?.size && 'before:border-r before:border-r-border',
        borders.left?.size && 'before:border-l before:border-l-border',
        borders.top?.size && 'before:border-t before:border-t-border'
      )}
      style={
        {
          ...cellBorderStyles(element.borders),
          textAlign: element.align,
          verticalAlign: element.verticalAlign as React.CSSProperties['verticalAlign'],
          // Inline, as in print: a cell's own colour wins over the theme's table fills.
          backgroundColor: element.background,
          '--cellBackground': element.background,
        } as React.CSSProperties
      }
      attributes={{
        ...props.attributes,
        colSpan,
        'data-table-cell-id': element.id,
        rowSpan,
      }}
    >
      <div
        className={cn(
          'relative z-20 box-border h-full px-2.5 py-1 [&>*]:my-0',
          element.verticalAlign === 'middle' && 'flex flex-col justify-center',
          element.verticalAlign === 'bottom' && 'flex flex-col justify-end',
        )}
        style={{
          minHeight: rowSpan === 1 ? 'var(--tableRowMinHeight, 0px)' : undefined,
        }}
      >
        {props.children}
      </div>

      {!readOnly && !isSelectionAreaVisible && (
        <TableCellResizeControls colIndex={colIndex} firstColumn={firstColumn} rowIndex={rowIndex} />
      )}

      {isSelectingRow && (
        <div className={blockSelectionVariants()} contentEditable={false} />
      )}
    </PlateElement>
  );
}

export function TableCellHeaderElement(
  props: React.ComponentProps<typeof TableCellElement>
) {
  return <TableCellElement {...props} isHeader />;
}
