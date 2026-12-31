import { SelectedCellsBar, TableAppendControls, TableCellResizeControls } from './table-controls';
import { TableResizeContext, useTableResizeController } from '@/features/table/table-resize';
import { TableColumnHandle, TableRowHandle } from '@/features/table/table-handles';
import { TableCaption } from './table-caption';
import { cellBorderStyles } from '@underleaf/document-export/html-node-properties';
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
  useTableColSizes,
  useTableElement,
  useTableValue,
} from '@platejs/table/react';
import {
  NodeApi,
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

import {
  TABLE_CONTROL_COLUMN_WIDTH,
  TABLE_DEFERRED_COLUMN_RESIZE_CELL_COUNT,
  fitColumnsToWords,
  fitTableColumnSizes,
  isAutoTableLayout,
  isProseTable,
  resolveTableColumnSizes,
  shouldDeferTableColumnResize,
  tableColumnVariables,
  tableWidth,
} from '@/features/table/table-layout';

import { useLongestWords } from '@/features/table/longest-words';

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
    const colSizes = useTableColSizes();
    const controlColumnWidth = hasControls ? TABLE_CONTROL_COLUMN_WIDTH : 0;
    const dragIndicatorRef = React.useRef<HTMLDivElement>(null);
    const hoverIndicatorRef = React.useRef<HTMLDivElement>(null);
    const deferColumnResize = shouldDeferTableColumnResize(
      colSizes.length,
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
      controlColumnWidth,
      deferColumnResize,
      dragIndicatorRef,
      hoverIndicatorRef,
      marginLeft,
      tablePath,
      tableRef,
      wrapperRef,
    });
    // The table fills the text width, as it does in print: stored sizes
    // set the proportions, and with none stored the content sets them.
    const isAutoLayout = isAutoTableLayout(colSizes);
    const prose = React.useMemo(
      () => isAutoLayout && isProseTable(props.element.children as TTableRowElement[], NodeApi.string),
      [isAutoLayout, props.element.children]
    );
    const availableWidth = useAvailableTableWidth(
      wrapperRef,
      controlColumnWidth + marginLeft
    );
    const longestWords = useLongestWords(tableRef, props.element, isAutoLayout);
    const resolvedColSizes = React.useMemo(
      () =>
        isAutoLayout
          ? []
          : fitColumnsToWords(
              fitTableColumnSizes(
                resolveTableColumnSizes(
                  colSizes,
                  getTableColumnCount(props.element)
                ),
                availableWidth
              ),
              longestWords.widths,
              longestWords.mayScroll
            ),
      [availableWidth, colSizes, isAutoLayout, longestWords, props.element]
    );
    const tableVariableStyle = React.useMemo(() => {
      if (isAutoLayout) {
        return {
          '--table-col-max': 'none',
          '--table-col-min': '0px',
        } as React.CSSProperties;
      }

      return tableColumnVariables(resolvedColSizes) as React.CSSProperties;
    }, [isAutoLayout, resolvedColSizes]);
    const width = isAutoLayout
      ? '100%'
      : `${tableWidth(resolvedColSizes, controlColumnWidth)}px`;

    // A table with hand-set cell borders keeps them instead of the theme's rules, as print does.
    const styled = React.useMemo(() => JSON.stringify(props.element.children ?? []).includes('"borders"'), [props.element.children]);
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
        style={{ paddingLeft: marginLeft }}
      >
        <TableResizeContext.Provider value={resizeController}>
          <div
            ref={wrapperRef}
            className={cn('group/table relative', isAutoLayout ? 'w-full' : 'w-fit')}
            data-table-active={isActive || undefined}
            style={tableVariableStyle}
          >
            <div
              ref={dragIndicatorRef}
              className="-translate-x-[1.5px] pointer-events-none absolute inset-y-0 z-36 hidden w-[3px] bg-ring/70"
              contentEditable={false}
            />
            <div
              ref={hoverIndicatorRef}
              className="-translate-x-[1.5px] pointer-events-none absolute inset-y-0 z-35 hidden w-[3px] bg-ring/80"
              contentEditable={false}
            />
            <table
              ref={tableRef}
              className={cn(
                'mr-0 ml-px table h-px border-collapse',
                isAutoLayout ? 'table-auto' : 'table-fixed',
                'data-[table-selecting=true]:[&_*::selection]:!bg-transparent',
                'data-[table-selecting=true]:[&_*::selection]:!text-inherit',
                'data-[table-selecting=true]:[&_*::-moz-selection]:!bg-transparent',
                'data-[table-selecting=true]:[&_*::-moz-selection]:!text-inherit',
                'data-[table-selecting=true]:[&_*]:!caret-transparent'
              )}
              style={{ width }}
              {...tableProps}
              data-prose-columns={prose || undefined}
              {...(styled ? { 'data-styled': '' } : {})}
            >
              <TableCaption readOnly={readOnly} />
              {resolvedColSizes.length > 0 && (
                <colgroup>
                  {hasControls && (
                    <col
                      style={{ width: controlColumnWidth, minWidth: controlColumnWidth, maxWidth: controlColumnWidth }}
                    />
                  )}
                  {resolvedColSizes.map((colSize, index) => (
                    <col key={index} style={{ maxWidth: colSize, minWidth: colSize, width: colSize }} />
                  ))}
                </colgroup>
              )}
              <tbody className="min-w-full">{children}</tbody>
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

/** How wide the table may be: the block's width less the row handles and any left margin. */
function useAvailableTableWidth(
  wrapperRef: React.RefObject<HTMLDivElement | null>,
  reserved: number
): number {
  const [width, setWidth] = React.useState(0);

  React.useLayoutEffect(() => {
    const block = wrapperRef.current?.parentElement;
    if (!block || typeof ResizeObserver === 'undefined') return;
    const read = () => {
      // One pixel is the table's own left offset (`ml-px`).
      const next = Math.max(0, block.clientWidth - reserved - 1);
      setWidth((current) => (Math.abs(current - next) < 0.5 ? current : next));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(block);
    return () => observer.disconnect();
  }, [reserved, wrapperRef]);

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
      ),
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
      className={cn('group/row', isDragging && 'opacity-50')}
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
          className="w-2 min-w-2 max-w-2 select-none p-0"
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
  const widthFor = (fallback: string) => {
    const terms = Array.from(
      { length: colSpan },
      (_, offset) => `var(--table-col-${col + offset}, var(${fallback}, 120px))`
    );

    return terms.length === 1 ? terms[0]! : `calc(${terms.join(' + ')})`;
  };
  // A content-sized table sets the fallbacks to "no limit" (see TableElement).
  const maxWidth = widthFor('--table-col-max');
  const minWidth = widthFor('--table-col-min');

  return {
    maxWidth,
    minWidth,
    borders,
    colIndex: col + colSpan - 1,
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

  const { borders, colIndex, colSpan, maxWidth, minWidth, rowIndex, rowSpan } =
    useTableCellPresentation(element);
  const cellText = NodeApi.string(element);
  const shortNumber = element.children.length === 1 && cellText.length <= 18 &&
    /^[+−-]?[$€£¥]?\d+(?:[.,]\d+)*%?$/.test(cellText.trim());

  return (
    <PlateElement
      {...props}
      as={isHeader ? 'th' : 'td'}
      className={cn(
        'relative h-full overflow-visible border-none p-0',
        // Cells take the page's own background so tables sit flat in both themes.
        element.background ? 'bg-(--cellBackground)' : 'bg-transparent',
        isHeader && 'text-left font-medium *:m-0',
        'before:size-full',
        'data-[table-cell-selected=true]:before:z-10',
        'data-[table-cell-selected=true]:before:bg-brand/5',
        "before:absolute before:box-border before:select-none before:content-['']",
        borders.bottom?.size && 'before:border-b before:border-b-border',
        borders.right?.size && 'before:border-r before:border-r-border',
        borders.left?.size && 'before:border-l before:border-l-border',
        borders.top?.size && 'before:border-t before:border-t-border'
      )}
      style={
        {
          ...cellBorderStyles(element.borders),
          textAlign: element.align,
          // Inline, as in print: a cell's own colour wins over the theme's table fills.
          backgroundColor: element.background,
          '--cellBackground': element.background,
          maxWidth,
          minWidth,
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
        className="relative z-20 box-border h-full px-2.5 py-1 [&>*]:my-0"
        style={{
          minHeight: rowSpan === 1 ? 'var(--tableRowMinHeight, 0px)' : undefined,
          minWidth: cellText === '' ? '3rem' : shortNumber ? 'min-content' : undefined,
          overflowWrap: shortNumber ? 'normal' : undefined,
        }}
      >
        {props.children}
      </div>

      {!readOnly && !isSelectionAreaVisible && (
        <TableCellResizeControls colIndex={colIndex} rowIndex={rowIndex} />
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
