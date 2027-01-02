import * as React from 'react';
import { PlateElement, withHOC } from 'platejs/react';
import { ResizableProvider } from '@platejs/resizable';
import { TableIcon } from "@/components/ui/icons";
import { ChartDataSheet } from '@/features/chart-data/chart-data-sheet';
import { cn } from '@/lib/utils';
import { useFigureEditor } from './use-figure-editor';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { BLOCK_EDIT_GROUP, BlockEditorPopover } from './block-editor-popover';
import { ChartPreview, readChartData } from './chart-preview';
import type { ChartDataset } from '@underleaf/document-export/chart-model';
import { FigureCaption } from './figure-caption';
import { CHART_TYPES, chartTypeOf, type ChartType } from '@underleaf/document-export/chart-model';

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
import { FigureFrame } from './figure-frame';

function ChartElementBase({
  attributes,
  children,
  className,
  editor,
  element,
  ...props
}: React.ComponentProps<typeof PlateElement>) {
  const { readOnly, agentEditing, figureRef, caption, updateCaption, setFields } = useFigureEditor(element);

  const { labels, datasets } = readChartData(element);

  const [isEditingData, setIsEditingData] = React.useState(false);
  const updateData = (labels: string[], datasets: ChartDataset[]) => setFields({ labels, datasets });
  const setChartType = (chartType: ChartType) => setFields({ chartType });

  return (
    <PlateElement
      className={cn('my-4 select-none', className)}
      editor={editor}
      element={element}
      attributes={{
        ...attributes,
        'data-plate-open-context-menu': true,
      }}
      {...props}
    >
      <FigureFrame ref={figureRef} align={element.align} agentEditing={agentEditing} readOnly={readOnly} className={BLOCK_EDIT_GROUP}>
        <div className="w-full">
          {!readOnly && (
            <BlockEditorPopover open={isEditingData} onOpenChange={setIsEditingData} label="Edit chart data" icon={<TableIcon />} anchor={figureRef} className="w-auto min-w-72 max-w-[min(44rem,calc(100vw-1.5rem))]">
              <div className="mb-2 flex items-center justify-between gap-3">
                <span className="text-ui font-medium text-foreground">Chart data</span>
                <Select value={chartTypeOf(element)} onValueChange={(next) => { if (next) setChartType(next as ChartType); }}>
                  <SelectTrigger size="sm" aria-label="Chart type" className="h-7 text-ui">
                    <SelectValue>{CHART_TYPE_LABELS[chartTypeOf(element)]}</SelectValue>
                  </SelectTrigger>
                  <SelectContent align="end">
                    {CHART_TYPES.map((type) => <SelectItem key={type} value={type}>{CHART_TYPE_LABELS[type]}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <ChartDataSheet labels={labels} datasets={datasets} scatter={chartTypeOf(element) === 'scatter'} onChange={updateData} />
            </BlockEditorPopover>
          )}

          <ChartPreview element={element} />

          <FigureCaption name="Chart caption" value={caption} onValueChange={updateCaption} readOnly={readOnly} />
        </div>
      </FigureFrame>
      {children}
    </PlateElement>
  );
}

export const ChartElement = withHOC(ResizableProvider, ChartElementBase);
