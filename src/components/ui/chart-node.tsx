'use client';

import * as React from 'react';
import { PlateElement, useEditorRef } from 'platejs/react';
import { BarChart3, Plus, Trash2, Table as TableIcon } from 'lucide-react';
import { Button } from '@/components/ui/plate/button';
import { cn } from '@/lib/utils';

export function ChartElement({
  attributes,
  children,
  className,
  editor,
  element,
  ...props
}: React.ComponentProps<typeof PlateElement>) {
  const editorRef = useEditorRef();

  const title = typeof element.title === 'string' ? element.title : 'Quarterly Growth';
  const labels: string[] = Array.isArray(element.labels) ? element.labels : ['Q1', 'Q2', 'Q3', 'Q4'];
  const rawDatasets = Array.isArray(element.datasets) ? element.datasets : [{ label: 'Sales', data: [12, 19, 3, 5] }];
  const datasets = rawDatasets.map((d: any) => ({
    label: typeof d.label === 'string' ? d.label : 'Series',
    data: Array.isArray(d.data) ? d.data.map((v: any) => Number(v) || 0) : [0, 0, 0, 0],
  }));
  const caption = typeof element.caption === 'string' ? element.caption : '';

  const [isEditingData, setIsEditingData] = React.useState(false);

  const updateTitle = (newTitle: string) => {
    const currentPath = editorRef.api.findPath(element);
    if (currentPath) editorRef.tf.setNodes({ title: newTitle }, { at: currentPath });
  };

  const updateCaption = (newCaption: string) => {
    const currentPath = editorRef.api.findPath(element);
    if (currentPath) editorRef.tf.setNodes({ caption: newCaption }, { at: currentPath });
  };

  const updateData = (newLabels: string[], newDatasets: any[]) => {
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
    const nextDatasets = datasets.map((d: any, sIdx: number) => {
      if (sIdx !== seriesIndex) return d;
      const nextData = [...d.data];
      nextData[dataIndex] = val;
      return { ...d, data: nextData };
    });
    updateData(labels, nextDatasets);
  };

  const addColumn = () => {
    const nextLabels = [...labels, `Category ${labels.length + 1}`];
    const nextDatasets = datasets.map((d: any) => ({ ...d, data: [...d.data, 0] }));
    updateData(nextLabels, nextDatasets);
  };

  const removeColumn = (index: number) => {
    if (labels.length <= 1) return;
    const nextLabels = labels.filter((_, i) => i !== index);
    const nextDatasets = datasets.map((d: any) => ({
      ...d,
      data: d.data.filter((_: any, i: number) => i !== index),
    }));
    updateData(nextLabels, nextDatasets);
  };

  const allVals = datasets.flatMap((d: any) => d.data);
  const maxVal = Math.max(...allVals, 1);

  const colors = ['#3b82f6', '#ef4444', '#22c55e', '#eab308'];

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
              onChange={(e) => updateTitle(e.target.value)}
              placeholder="Chart Title"
              className="bg-transparent text-xs font-semibold text-foreground outline-none"
            />
          </div>
          <Button
            variant={isEditingData ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setIsEditingData(!isEditingData)}
            className="h-7 gap-1 px-2 text-xs"
          >
            <TableIcon className="size-3.5" />
            {isEditingData ? 'Hide Data' : 'Edit Data'}
          </Button>
        </div>

        {isEditingData && (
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
                          onChange={(e) => setLabelValue(i, e.target.value)}
                          className="w-20 rounded border border-border bg-background px-1 py-0.5 text-xs text-foreground"
                        />
                        <button
                          type="button"
                          onClick={() => removeColumn(i)}
                          className="text-muted-foreground hover:text-destructive cursor-pointer"
                        >
                          <Trash2 className="size-3" />
                        </button>
                      </div>
                    </th>
                  ))}
                  <th className="pb-1 text-left">
                    <Button variant="ghost" size="icon" className="size-6" onClick={addColumn}>
                      <Plus className="size-3" />
                    </Button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {datasets.map((d: any, sIdx: number) => (
                  <tr key={sIdx} className="border-b border-border/40">
                    <td className="py-1.5 font-medium text-foreground">{d.label}</td>
                    {d.data.map((val: number, dIdx: number) => (
                      <td key={dIdx} className="py-1.5 pr-2">
                        <input
                          type="number"
                          value={val}
                          onChange={(e) => setSeriesDataValue(sIdx, dIdx, Number(e.target.value) || 0)}
                          className="w-20 rounded border border-border bg-background px-1 py-0.5 text-xs text-foreground"
                        />
                      </td>
                    ))}
                    <td />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Visual Bar Chart */}
        <div className="p-6 flex flex-col items-center justify-center bg-background/50">
          <div className="flex h-48 w-full max-w-lg items-end gap-6 border-b border-border pb-2">
            {labels.map((l, i) => (
              <div key={i} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                <div className="flex items-end gap-1 w-full justify-center h-full">
                  {datasets.map((d: any, sIdx: number) => {
                    const v = d.data[i] || 0;
                    const heightPct = Math.max((v / maxVal) * 100, 4);
                    return (
                      <div
                        key={sIdx}
                        style={{ height: `${heightPct}%`, backgroundColor: colors[sIdx % colors.length] }}
                        className="w-4 rounded-t transition-all"
                        title={`${d.label}: ${v}`}
                      />
                    );
                  })}
                </div>
                <span className="text-[11px] font-medium text-muted-foreground truncate max-w-[60px]">{l}</span>
              </div>
            ))}
          </div>

          {/* Legend */}
          <div className="mt-4 flex flex-wrap gap-4 justify-center">
            {datasets.map((d: any, sIdx: number) => (
              <div key={sIdx} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <div className="size-2.5 rounded-sm" style={{ backgroundColor: colors[sIdx % colors.length] }} />
                <span>{d.label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="border-t border-border/40 px-3.5 py-1.5 bg-muted/20">
          <input
            value={caption}
            onChange={(e) => updateCaption(e.target.value)}
            placeholder="Add a figure caption…"
            className="w-full bg-transparent text-xs text-muted-foreground placeholder:text-muted-foreground/50 outline-none"
          />
        </div>
      </div>
      {children}
    </PlateElement>
  );
}
