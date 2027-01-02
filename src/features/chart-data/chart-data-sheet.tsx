import { useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';

import { ChartNumberInput } from '@/components/ui/chart-number-input';
import { PlusIcon, XIcon } from '@/components/ui/icons';
import type { ChartDataset } from '@underleaf/document-export/chart-model';
import { cn } from '@/lib/utils';
import { addCategory, parseCells, pasteCells, removeCategory, writeChartValue } from './chart-cells';

const CELL = 'h-7 w-full min-w-0 bg-transparent px-2 text-ui text-foreground outline-none placeholder:text-muted-foreground focus:relative focus:z-10 focus:outline-solid focus:outline-2 focus:-outline-offset-2 focus:outline-ring';
const BORDER = 'border border-line p-0';
const REMOVE = 'absolute top-1/2 right-1 z-20 flex size-5 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground opacity-0 hover:bg-fill-pressed hover:text-foreground focus-visible:opacity-100 disabled:hidden';

/**
 * A chart's numbers as a small sheet: a row for each category, a column for each series. Return goes to the cell
 * below and starts a new row under the last one, the arrows move between rows, and cells copied from a spreadsheet
 * fill the sheet from the cell they are pasted in.
 */
export function ChartDataSheet({ labels, datasets, scatter, onChange }: {
  labels: string[];
  datasets: ChartDataset[];
  scatter?: boolean;
  onChange: (labels: string[], datasets: ChartDataset[]) => void;
}) {
  const table = useRef<HTMLTableElement>(null);
  const [newCategory, setNewCategory] = useState('');
  const change = (next: { labels: string[]; datasets: ChartDataset[] }) => onChange(next.labels, next.datasets);
  const chart = { labels, datasets, scatter };

  const focusCell = (row: number, column: number) => {
    const input = table.current?.querySelector<HTMLInputElement>(`[data-cell="${row}:${column}"]`);
    input?.focus();
    input?.select();
    return !!input;
  };
  const cellOf = (target: EventTarget): [number, number] | undefined => {
    const cell = target instanceof HTMLElement ? target.dataset.cell?.split(':').map(Number) : undefined;
    return cell && [cell[0]!, cell[1]!];
  };
  const addRow = () => {
    const label = newCategory.trim();
    if (!label) return;
    change(addCategory(chart, label));
    setNewCategory('');
    requestAnimationFrame(() => focusCell(labels.length, 0));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const cell = cellOf(event.target);
    if (!cell || event.nativeEvent.isComposing) return;
    const [row, column] = cell;
    const by = event.key === 'Enter' ? (event.shiftKey ? -1 : 1) : event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!by) return;
    event.preventDefault();
    if (row === labels.length && event.key === 'Enter' && !event.shiftKey) addRow();
    // Under the last number is the row a new category is typed in.
    else if (!focusCell(row + by, column)) focusCell(row + by, -1);
  };
  const onPaste = (event: ClipboardEvent) => {
    const cell = cellOf(event.target);
    const cells = parseCells(event.clipboardData.getData('text/plain'));
    if (!cell || !cells) return;
    event.preventDefault();
    change(pasteCells(chart, cells, cell[0], cell[1]));
  };

  return (
    <div className="overflow-x-auto" onKeyDown={onKeyDown} onPaste={onPaste}>
      <table ref={table} className="w-full border-collapse text-ui">
        <thead>
          <tr>
            <th scope="col" className={cn(BORDER, 'min-w-36 px-2 text-left font-medium')}>Category</th>
            {datasets.map((series, column) => (
              <th key={column} scope="col" className={cn(BORDER, 'group/series relative min-w-24')}>
                <input
                  data-cell={`-1:${column}`}
                  aria-label={`Series ${column + 1} name`}
                  value={series.label || ''}
                  placeholder={`Series ${column + 1}`}
                  onChange={(event) => onChange(labels, datasets.map((other, index) => index === column ? { ...other, label: event.target.value } : other))}
                  className={cn(CELL, 'pr-6 font-medium')}
                />
                <button
                  type="button"
                  aria-label={`Remove series ${column + 1}`}
                  title="Remove series"
                  disabled={datasets.length <= 1}
                  onClick={() => onChange(labels, datasets.filter((_, index) => index !== column))}
                  className={cn(REMOVE, 'group-hover/series:opacity-100')}
                >
                  <XIcon className="size-3" />
                </button>
              </th>
            ))}
            <th className={cn(BORDER, 'w-20')}>
              <button
                type="button"
                aria-label="Add series"
                onClick={() => {
                  onChange(labels, [...datasets, { label: `Series ${datasets.length + 1}`, data: labels.map(() => 0) }]);
                  requestAnimationFrame(() => focusCell(-1, datasets.length));
                }}
                className="ui-focus flex h-7 w-full items-center gap-1 whitespace-nowrap px-2 font-normal text-muted-foreground hover:bg-fill-hover hover:text-foreground"
              >
                <PlusIcon className="size-3" />Series
              </button>
            </th>
          </tr>
        </thead>
        <tbody>
          {labels.map((label, row) => (
            <tr key={row} className="group/category">
              <td className={BORDER}>
                <input
                  data-cell={`${row}:-1`}
                  aria-label={`Category ${row + 1}`}
                  value={label}
                  onChange={(event) => onChange(labels.map((other, index) => index === row ? event.target.value : other), datasets)}
                  className={CELL}
                />
              </td>
              {datasets.map((series, column) => (
                <td key={column} className={BORDER}>
                  <ChartNumberInput
                    data-cell={`${row}:${column}`}
                    value={series.data[row] ?? 0}
                    disabled={scatter && Array.isArray(series.points) && row > series.points.length}
                    aria-label={`${series.label || `Series ${column + 1}`}, ${label}`}
                    onValueChange={(value) => {
                      const points = scatter && Array.isArray(series.points) ? { points: [...series.points] } : {};
                      const edited = { ...series, ...points, data: labels.map((_, index) => series.data[index] ?? 0) };
                      writeChartValue(edited, labels, row, value, scatter);
                      onChange(labels, datasets.map((other, index) => index === column ? edited : other));
                    }}
                    className={cn(CELL, 'tabular-nums')}
                  />
                </td>
              ))}
              <td className={cn(BORDER, 'relative')}>
                <button
                  type="button"
                  aria-label={`Remove category ${row + 1}`}
                  title="Remove category"
                  disabled={labels.length <= 1}
                  onClick={() => change(removeCategory(chart, row))}
                  className={cn(REMOVE, 'group-hover/category:opacity-100')}
                >
                  <XIcon className="size-3" />
                </button>
              </td>
            </tr>
          ))}
          <tr>
            <td className={BORDER}>
              <input
                data-cell={`${labels.length}:-1`}
                aria-label="New category"
                placeholder="New category"
                value={newCategory}
                onChange={(event) => setNewCategory(event.target.value)}
                onBlur={addRow}
                className={CELL}
              />
            </td>
            <td colSpan={datasets.length + 1} className={BORDER} />
          </tr>
        </tbody>
      </table>
    </div>
  );
}
