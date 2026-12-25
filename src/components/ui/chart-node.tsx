import * as React from 'react';
import { PlateElement, useEditorRef, useReadOnly, withHOC } from 'platejs/react';
import { ResizableProvider } from '@platejs/resizable';
import { TableIcon } from "@/components/ui/icons";
import { ChartDataSheet } from '@/features/chart-data/chart-data-sheet';
import { cn } from '@/lib/utils';
import { AgentEditingVeil } from './agent-editing-veil';
import { useAgentEditing } from '@/features/local-agent/use-agent-editing';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { BLOCK_EDIT_GROUP, BlockEditorPopover } from './block-editor-popover';
import { ChartPreview, readChartData } from './chart-preview';
import type { ChartDataset } from '@/lib/chart-model';
import { FigureCaption } from './figure-caption';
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
  const agentEditing = useAgentEditing(JSON.stringify(element));

  const { labels, datasets } = readChartData(element);
  const align = element.align === 'left' || element.align === 'right' ? element.align : 'center';
  const caption = typeof element.caption === 'string' ? element.caption : '';

  const [isEditingData, setIsEditingData] = React.useState(false);
  const figureRef = React.useRef<HTMLElement>(null);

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

  const setChartType = (chartType: ChartType) => {
    if (readOnly) return;
    const currentPath = editorRef.api.findPath(element);
    if (currentPath) editorRef.tf.setNodes({ chartType }, { at: currentPath });
  };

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
      <figure ref={figureRef} className={cn(BLOCK_EDIT_GROUP, 'group relative m-0 w-full cursor-default')} contentEditable={false}>
        <AgentEditingVeil active={agentEditing} />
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
                <ChartDataSheet labels={labels} datasets={datasets} onChange={updateData} />
              </BlockEditorPopover>
            )}

            <ChartPreview element={element} />

            <FigureCaption name="Chart caption" value={caption} onValueChange={updateCaption} readOnly={readOnly} />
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
