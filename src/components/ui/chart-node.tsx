'use client';

import * as React from 'react';
import { PlateElement, useEditorRef, useReadOnly } from 'platejs/react';
import { BarChart3, Plus, Trash2, Table as TableIcon } from "@/components/ui/icons";
import { Button } from '@/components/ui/plate/button';
import { cn } from '@/lib/utils';
import { ChartPreview, readChartData, type ChartDataset } from './chart-preview';

export function ChartElement({
  attributes,
  children,
  className,
  editor,
  element,
  ...props
}: React.ComponentProps<typeof PlateElement>) {
  const editorRef = useEditorRef();
  const readOnly = useReadOnly();

  const title = typeof element.title === 'string' ? element.title : '';
  const { labels, datasets } = readChartData(element);
  const caption = typeof element.caption === 'string' ? element.caption : '';

  const [isEditingData, setIsEditingData] = React.useState(false);

  const updateTitle = (newTitle: string) => {
    if (readOnly) return;
    const currentPath = editorRef.api.findPath(element);
    if (currentPath) editorRef.tf.setNodes({ title: newTitle }, { at: currentPath });
  };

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

  const addSeries = () => updateData(labels, [...datasets, { label: `Series ${datasets.length + 1}`, data: labels.map(() => 0) }]);
  const renameSeries = (index: number, label: string) => updateData(labels, datasets.map((dataset, i) => i === index ? { ...dataset, label } : dataset));
  const removeSeries = (index: number) => updateData(labels, datasets.filter((_, i) => i !== index));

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
      <div className="rounded-xl border border-border/80 bg-card overflow-hidden shadow-xs">
        <div className="flex items-center justify-between border-b border-border/60 bg-muted/40 px-3.5 py-2">
          <div className="flex items-center gap-2">
            <BarChart3 className="size-4 text-primary" />
            <input
              value={title}
              readOnly={readOnly}
              onChange={(e) => updateTitle(e.target.value)}
              aria-label="Chart title"
              placeholder="Chart Title"
              className="bg-transparent text-xs font-semibold text-foreground outline-none"
            />
          </div>
          <Button
            variant={isEditingData ? 'secondary' : 'ghost'}
            size="sm"
            disabled={readOnly}
            onClick={() => setIsEditingData(!isEditingData)}
            className="h-7 gap-1 px-2 text-xs"
          >
            <TableIcon className="size-3.5" />
            {isEditingData ? 'Hide Data' : 'Edit Data'}
          </Button>
        </div>

        {isEditingData && !readOnly && (
          <div className="border-b border-border/60 bg-muted/20 p-3 overflow-x-auto">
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
                        <input
                          type="number"
                          value={val}
                          aria-label={`${d.label || `Series ${sIdx + 1}`}, ${labels[dIdx]}`}
                          onChange={(e) => setSeriesDataValue(sIdx, dIdx, Number.isFinite(e.target.valueAsNumber) ? e.target.valueAsNumber : 0)}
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

        <ChartPreview labels={labels} datasets={datasets} />

        <div className="border-t border-border/40 px-3.5 py-1.5 bg-muted/20">
          <input
            value={caption}
            readOnly={readOnly}
            onChange={(e) => updateCaption(e.target.value)}
            aria-label="Chart caption"
            placeholder="Add a figure caption…"
            className="w-full bg-transparent text-xs text-muted-foreground placeholder:text-muted-foreground/50 outline-none"
          />
        </div>
      </div>
      {children}
    </PlateElement>
  );
}
