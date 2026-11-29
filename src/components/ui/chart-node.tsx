'use client';

import * as React from 'react';
import { PlateElement, useEditorRef, useReadOnly, withHOC } from 'platejs/react';
import { ResizableProvider } from '@platejs/resizable';
import { Plus, Trash2, Table as TableIcon } from "@/components/ui/icons";
import { Button } from '@/components/ui/plate/button';
import { cn } from '@/lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ChartNumberInput } from './chart-number-input';
import { ChartPreview, readChartData, type ChartDataset } from './chart-preview';
import { CHART_TYPES, chartTypeOf, type ChartType } from '@/lib/chart-model';

const CHART_TYPE_LABELS: Record<ChartType, string> = {
  bar: 'Bar',
  horizontalBar: 'Horizontal bar',
  stackedBar: 'Stacked bar',
  stackedHorizontalBar: 'Stacked horizontal bar',
  line: 'Line',
  area: 'Area',
  scatter: 'Scatter',
  pie: 'Pie',
  donut: 'Donut',
};
import {
  mediaResizeHandleVariants,
  Resizable,
  ResizeHandle,
} from './resize-handle';

function ChartElementBase({
  attributes,
  children,
  className,
  editor,
  element,
  ...props
}: React.ComponentProps<typeof PlateElement>) {
  const editorRef = useEditorRef();
  const readOnly = useReadOnly();

  const { labels, datasets } = readChartData(element);
  const align = element.align === 'left' || element.align === 'right' ? element.align : 'center';
  const caption = typeof element.caption === 'string' ? element.caption : '';

  const [isEditingData, setIsEditingData] = React.useState(false);

  const updateCaption = (newCaption: string) => {
    if (readOnly) return;
    const currentPath = editorRef.api.findPath(element);
    if (currentPath) editorRef.tf.setNodes({ caption: newCaption }, { at: currentPath });
  };

  const updateData = (newLabels: string[], newDatasets: ChartDataset[]) => {
    if (readOnly) return;
    const currentPath = editorRef.api.findPath(element);
    if (currentPath) {
      editorRef.tf.setNodes({ labels: newLabels, datasets: newDatasets }, { at: currentPath });
    }
  };

  const setLabelValue = (index: number, val: string) => {
    const next = [...labels];
    next[index] = val;
    updateData(next, datasets);
  };

  const setSeriesDataValue = (seriesIndex: number, dataIndex: number, val: number) => {
    const nextDatasets = datasets.map((d, sIdx) => {
      if (sIdx !== seriesIndex) return d;
      const nextData = [...d.data];
      nextData[dataIndex] = val;
      return { ...d, data: nextData };
    });
    updateData(labels, nextDatasets);
  };

  const addColumn = () => {
    const nextLabels = [...labels, `Category ${labels.length + 1}`];
    const nextDatasets = datasets.map((d) => ({ ...d, data: [...d.data, 0] }));
    updateData(nextLabels, nextDatasets);
  };

  const removeColumn = (index: number) => {
    if (labels.length <= 1) return;
    const nextLabels = labels.filter((_, i) => i !== index);
    const nextDatasets = datasets.map((d) => ({
      ...d,
      data: d.data.filter((_, i) => i !== index),
    }));
    updateData(nextLabels, nextDatasets);
  };

  const setChartType = (chartType: ChartType) => {
    if (readOnly) return;
    const currentPath = editorRef.api.findPath(element);
    if (currentPath) editorRef.tf.setNodes({ chartType }, { at: currentPath });
  };

  const addSeries = () => updateData(labels, [...datasets, { label: `Series ${datasets.length + 1}`, data: labels.map(() => 0) }]);
  const renameSeries = (index: number, label: string) => updateData(labels, datasets.map((dataset, i) => i === index ? { ...dataset, label } : dataset));
  const removeSeries = (index: number) => datasets.length > 1 && updateData(labels, datasets.filter((_, i) => i !== index));

  return (
    <PlateElement
      className={cn('my-4 select-none', className)}
      editor={editor}
      element={element}
      attributes={{
        ...attributes,
        contentEditable: false,
        'data-plate-open-context-menu': true,
      }}
      {...props}
    >
      <figure className="group/chart group relative m-0 w-full cursor-default" contentEditable={false}>
        <Resizable
          align={align}
          className="group"
          options={{ align, maxWidth: '100%', minWidth: 92, readOnly }}
        >
          <ResizeHandle
            className={mediaResizeHandleVariants({ direction: 'left' })}
            options={{ direction: 'left' }}
          />
          <div className="w-full">
            <>
              {!readOnly && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={isEditingData ? 'Hide Data' : 'Edit Data'}
                  aria-pressed={isEditingData}
                  title={isEditingData ? 'Hide Data' : 'Edit Data'}
                  data-underleaf-ui
                  data-plate-prevent-deselect
                  data-plate-prevent-unselect
                  onClick={() => setIsEditingData((editing) => !editing)}
                  className={cn('absolute right-1 top-1 z-10 size-7 rounded-md bg-background/85 text-muted-foreground backdrop-blur-sm transition-opacity duration-150 hover:bg-muted hover:text-foreground', !isEditingData && 'opacity-0 focus-visible:opacity-100 group-hover/chart:opacity-100 max-md:opacity-100')}
                >
                  <TableIcon className="size-4" />
                </Button>
              )}
            </>

            {isEditingData && !readOnly && (
              <div className="mb-3 overflow-x-auto" data-underleaf-ui>
                <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
                  Chart type
                  <Select value={chartTypeOf(element)} onValueChange={(next) => { if (next) setChartType(next as ChartType); }}>
                    <SelectTrigger size="sm" aria-label="Chart type" className="h-7 text-xs">
                      <SelectValue>{CHART_TYPE_LABELS[chartTypeOf(element)]}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {CHART_TYPES.map((type) => <SelectItem key={type} value={type}>{CHART_TYPE_LABELS[type]}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-border">
                      <th className="pb-1 text-left font-medium text-muted-foreground">Series</th>
                      {labels.map((l, i) => (
                        <th key={i} className="pb-1 text-left font-medium">
                          <div className="flex items-center gap-1">
                            <input
                              value={l}
                              aria-label={`Category ${i + 1}`}
                              onChange={(e) => setLabelValue(i, e.target.value)}
                              className="w-20 rounded border border-border bg-background px-1 py-0.5 text-xs text-foreground"
                            />
                            <button
                              type="button"
                              onClick={() => removeColumn(i)}
                              disabled={labels.length <= 1}
                              aria-label={`Remove category ${i + 1}`}
                              className="text-muted-foreground hover:text-destructive cursor-pointer"
                            >
                              <Trash2 className="size-3" />
                            </button>
                          </div>
                        </th>
                      ))}
                      <th className="pb-1 text-left">
                        <Button variant="ghost" size="icon" className="size-6" aria-label="Add category" onClick={addColumn}>
                          <Plus className="size-3" />
                        </Button>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {datasets.map((d, sIdx) => (
                      <tr key={sIdx} className="border-b border-border/40">
                        <td className="py-1.5 font-medium text-foreground">
                          <input aria-label={`Series ${sIdx + 1} name`} value={d.label || ''} onChange={(event) => renameSeries(sIdx, event.target.value)} className="w-24 rounded border border-border bg-background px-1 py-0.5" />
                        </td>
                        {d.data.map((val: number, dIdx: number) => (
                          <td key={dIdx} className="py-1.5 pr-2">
                            <ChartNumberInput
                              value={val}
                              aria-label={`${d.label || `Series ${sIdx + 1}`}, ${labels[dIdx]}`}
                              onValueChange={(value) => setSeriesDataValue(sIdx, dIdx, value)}
                              className="w-20 rounded border border-border bg-background px-1 py-0.5 text-xs text-foreground"
                            />
                          </td>
                        ))}
                        <td><Button variant="ghost" size="icon" aria-label={`Remove series ${sIdx + 1}`} onClick={() => removeSeries(sIdx)}><Trash2 className="size-3" /></Button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <Button variant="outline" size="sm" onClick={addSeries} className="mt-2 gap-1"><Plus className="size-3" />Add series</Button>
              </div>
            )}

            <ChartPreview element={element} />

            <div className="mt-1">
              <input
                value={caption}
                readOnly={readOnly}
                onChange={(e) => updateCaption(e.target.value)}
                aria-label="Chart caption"
                placeholder={readOnly ? undefined : 'Add a caption'}
                className="w-full bg-transparent text-center text-xs text-muted-foreground outline-none placeholder:text-transparent focus:placeholder:text-muted-foreground/50 group-hover/chart:placeholder:text-muted-foreground/50"
              />
            </div>
          </div>
          <ResizeHandle
            className={mediaResizeHandleVariants({ direction: 'right' })}
            options={{ direction: 'right' }}
          />
        </Resizable>
      </figure>
      {children}
    </PlateElement>
  );
}

export const ChartElement = withHOC(ResizableProvider, ChartElementBase);
