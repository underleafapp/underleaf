import type { TElement } from 'platejs';
import { KEYS } from 'platejs';
import { PlusIcon, TrashIcon } from '@underleaf/document-export/product-icons';
import { CHART_TYPES, chartTypeOf, normalizeChartData, type ChartType } from '@underleaf/document-export/chart-model';
import { normalizePlotData, type PlotFunction } from '@underleaf/document-export/function-plot-svg';
import { usePlotSamples } from '@/lib/plot-samples';
import { mediaCaptionText } from '@underleaf/document-export/media-caption';

import { ChartNumberInput } from '@/components/ui/chart-number-input';
import { Segmented } from '@/components/ui/segmented';
import { cn } from '@/lib/utils';
import { ChoiceField, text, TextField, useBlockSetter, type Fields } from './block-fields';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { FIELD, PanelField, PanelRow, PanelSection } from '@/components/ui/inspector';
import { SwitchRow } from './page-settings-controls';

/** Blocks drawn as a figure: they take a width, a place on the line and a caption. */
export const FIGURES: Record<string, string> = { [KEYS.img]: 'Image', mermaid: 'Diagram', drawing: 'Drawing', barchart: 'Chart', plot: 'Graph', terminal: 'Terminal' };

const WIDTHS = [
  { value: '25%', label: '¼' },
  { value: '50%', label: '½' },
  { value: '75%', label: '¾' },
  { value: '100%', label: 'Full' },
] as const;
const PLACEMENTS = [
  { value: 'left', label: 'Left' },
  { value: 'center', label: 'Center' },
  { value: 'right', label: 'Right' },
] as const;
const MERMAID_THEMES = [
  { value: 'default', label: 'Document' },
  { value: 'neutral', label: 'Neutral' },
  { value: 'forest', label: 'Forest' },
  { value: 'dark', label: 'Dark' },
] as const;
const CHART_TYPE_LABELS: Record<ChartType, string> = {
  bar: 'Bar', horizontalBar: 'Horizontal bar', stackedBar: 'Stacked bar', stackedHorizontalBar: 'Stacked horizontal bar',
  line: 'Line', area: 'Area', scatter: 'Scatter', pie: 'Pie', donut: 'Donut',
};
const BAR_RADII = [
  { value: '0', label: 'Square' },
  { value: '3', label: 'Soft' },
  { value: '8', label: 'Round' },
] as const;
const MAX_FUNCTIONS = 8;

/** Settings every figure shares (width, position, caption), then the ones its kind adds. */
export function FigureOptions({ block }: { block: TElement }) {
  const set = useBlockSetter(block);
  const node = block as TElement & Fields;
  const type = block.type;
  // Images keep their caption as rich text, as the caption under the picture edits it.
  const caption = mediaCaptionText(node.caption);
  const setCaption = (value: string | undefined) => set({ caption: value === undefined ? undefined : type === KEYS.img ? [{ text: value }] : value });

  return (
    <>
      <PanelSection title={FIGURES[type]!}>
        <PanelField label="Width">
          <Segmented label="Width" value={typeof node.width === 'string' ? node.width : undefined} options={WIDTHS} onChange={(width) => set({ width })} />
        </PanelField>
        <PanelField label="Position">
          <Segmented label="Position" value={typeof node.align === 'string' ? node.align : 'center'} options={PLACEMENTS} onChange={(align) => set({ align })} />
        </PanelField>
        <TextField label="Caption" wide value={caption} placeholder="No caption" onCommit={setCaption} />
        {type === KEYS.img && <TextField label="Alt text" wide value={text(node.alt)} placeholder="Describe the image for screen readers" onCommit={(alt) => set({ alt })} />}
      </PanelSection>
      {type === 'mermaid' && <DiagramOptions block={block} />}
      {type === 'barchart' && <ChartOptions block={block} />}
      {type === 'plot' && <PlotOptions block={block} />}
      {type === 'terminal' && <TerminalOptions block={block} />}
    </>
  );
}

function DiagramOptions({ block }: { block: TElement }) {
  const set = useBlockSetter(block);
  const node = block as TElement & Fields;
  return (
    <PanelSection title="Diagram">
      <ChoiceField
        label="Colors"
        value={(typeof node.theme === 'string' ? node.theme : 'default') as (typeof MERMAID_THEMES)[number]['value']}
        options={MERMAID_THEMES}
        onChange={(theme) => set({ theme })}
      />
    </PanelSection>
  );
}

const TERMINAL_THEMES = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
] as const;
const TERMINAL_WINDOWS = [
  { value: 'mac', label: 'Window' },
  { value: 'plain', label: 'Title only' },
  { value: 'none', label: 'None' },
] as const;

function TerminalOptions({ block }: { block: TElement }) {
  const set = useBlockSetter(block);
  const node = block as TElement & Fields;
  const chrome = node.chrome === 'plain' || node.chrome === 'none' ? node.chrome : 'mac';
  return (
    <PanelSection title="Terminal">
      {chrome !== 'none' && <TextField label="Title" wide value={text(node.title)} placeholder="None" onCommit={(title) => set({ title })} />}
      <ChoiceField
        label="Theme"
        value={(node.theme === 'light' ? 'light' : 'dark') as (typeof TERMINAL_THEMES)[number]['value']}
        options={TERMINAL_THEMES}
        onChange={(theme) => set({ theme })}
      />
      <ChoiceField
        label="Frame"
        value={chrome as (typeof TERMINAL_WINDOWS)[number]['value']}
        options={TERMINAL_WINDOWS}
        onChange={(chrome) => set({ chrome })}
      />
    </PanelSection>
  );
}

function ChartOptions({ block }: { block: TElement }) {
  const set = useBlockSetter(block);
  const node = block as TElement & Fields;
  const model = normalizeChartData(node);
  const type = chartTypeOf(node);
  const round = type !== 'pie' && type !== 'donut' && type !== 'line' && type !== 'area' && type !== 'scatter';
  const radius = String(BAR_RADII.reduce((best, option) => (Math.abs(Number(option.value) - model.barRadius) < Math.abs(Number(best.value) - model.barRadius) ? option : best)).value);
  return (
    <PanelSection title="Display">
      <ChoiceField label="Type" wide value={type} options={CHART_TYPES.map((value) => ({ value, label: CHART_TYPE_LABELS[value] }))} onChange={(chartType) => set({ chartType })} />
      <TextField label="Title" value={text(node.title)} placeholder="None" onCommit={(title) => set({ title })} />
      {type !== 'pie' && type !== 'donut' && (
        <>
          <TextField label="X axis" value={text(node.xAxisLabel)} placeholder="No label" onCommit={(xAxisLabel) => set({ xAxisLabel })} />
          <TextField label="Y axis" value={text(node.yAxisLabel)} placeholder="No label" onCommit={(yAxisLabel) => set({ yAxisLabel })} />
        </>
      )}
      <SwitchRow id="chart-values" label="Show values" checked={model.showValues} onChange={(showValues) => set({ showValues })} />
      <SwitchRow id="chart-legend" label="Legend" checked={model.showLegend} onChange={(showLegend) => set({ showLegend })} />
      {type !== 'pie' && type !== 'donut' && (
        <>
          <SwitchRow id="chart-grid" label="Grid lines" checked={model.showGrid} onChange={(showGrid) => set({ showGrid })} />
          {(type === 'line' || type === 'scatter') && (
            <SwitchRow id="chart-zero" label="Start at zero" checked={model.beginAtZero} onChange={(beginAtZero) => set({ beginAtZero })} />
          )}
        </>
      )}
      {round && (
        <PanelRow label="Bar corners">
          <Segmented label="Bar corners" className="w-44" value={radius} options={BAR_RADII} onChange={(value) => set({ barRadius: Number(value) })} />
        </PanelRow>
      )}
      <p className="px-1 pt-1 text-2xs text-muted-foreground">Edit the numbers with the table button on the chart.</p>
    </PanelSection>
  );
}

function PlotOptions({ block }: { block: TElement }) {
  const set = useBlockSetter(block);
  const node = block as TElement & Fields;
  const model = normalizePlotData(node);
  const functions: PlotFunction[] = model.functions;
  const { samples } = usePlotSamples(model);
  const errors = samples?.map((result) => result && 'error' in result ? result.error : undefined) ?? [];
  const setFunctions = (next: PlotFunction[]) => set({ functions: next });
  return (
    <PanelSection title="Curves and axes">
      <PanelField label="Functions">
        <div className="flex flex-col gap-1.5">
          {functions.map((fn, index) => (
            <div key={index}>
              <div className="flex items-center gap-1.5">
                <span className="shrink-0 font-mono text-xs text-muted-foreground">y =</span>
                <FunctionInput
                  label={`Function ${index + 1}`}
                  value={fn.expression}
                  invalid={Boolean(errors[index])}
                  onCommit={(expression) => setFunctions(functions.map((current, i) => (i === index ? { ...current, expression } : current)))}
                />
                <IconButton size="xs"
                  type="button"
                  aria-label={`Remove function ${index + 1}`}
                  disabled={functions.length <= 1}
                  onClick={() => setFunctions(functions.filter((_, i) => i !== index))}
                >
                  <TrashIcon className="size-3.5" />
                </IconButton>
              </div>
              {errors[index] && <p className="mt-0.5 pl-8 text-2xs text-destructive">{errors[index]}</p>}
            </div>
          ))}
          <Button variant="ghost" size="sm"
            type="button"
            disabled={functions.length >= MAX_FUNCTIONS}
            onClick={() => setFunctions([...functions, { expression: '' }])}
            className="self-start"
          >
            <PlusIcon className="size-3.5" />Add function
          </Button>
          <p className="text-2xs text-muted-foreground">A function of x: <span className="font-mono">x^2 - 3x</span>, <span className="font-mono">2sin(x)</span>, <span className="font-mono">e^(-x)</span>, <span className="font-mono">ln(x)</span>.</p>
        </div>
      </PanelField>
      <PanelRow label="x from">
        <RangeInputs low={model.xMin} high={model.xMax} onChange={(xMin, xMax) => set({ xMin, xMax })} />
      </PanelRow>
      <PanelRow label="y from">
        <BoundInputs low={model.yMin} high={model.yMax} onChange={(fields) => set(fields)} />
      </PanelRow>
      <TextField label="Title" value={text(node.title)} placeholder="None" onCommit={(title) => set({ title })} />
      <TextField label="X axis" value={text(node.xAxisLabel)} placeholder="No label" onCommit={(xAxisLabel) => set({ xAxisLabel })} />
      <TextField label="Y axis" value={text(node.yAxisLabel)} placeholder="No label" onCommit={(yAxisLabel) => set({ yAxisLabel })} />
      <SwitchRow id="plot-grid" label="Grid lines" checked={model.showGrid} onChange={(showGrid) => set({ showGrid })} />
      <SwitchRow id="plot-legend" label="Legend" checked={model.showLegend} onChange={(showLegend) => set({ showLegend })} />
    </PanelSection>
  );
}

/** A function field: every keystroke is saved, so the graph follows as you type. */
function FunctionInput({ label, value, invalid, onCommit }: { label: string; value: string; invalid: boolean; onCommit: (value: string) => void }) {
  return (
    <input
      aria-label={label}
      aria-invalid={invalid || undefined}
      spellCheck={false}
      autoComplete="off"
      value={value}
      placeholder="sin(x)"
      onChange={(event) => onCommit(event.target.value)}
      className={cn('h-7 min-w-0 flex-1 rounded-md bg-secondary px-2 font-mono text-xs text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring', invalid && 'ring-1 ring-destructive')}
    />
  );
}

const NUMBER = cn(FIELD, 'w-14 rounded-md bg-secondary text-center');

function RangeInputs({ low, high, onChange }: { low: number; high: number; onChange: (low: number, high: number) => void }) {
  return (
    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <ChartNumberInput aria-label="x from" value={low} onValueChange={(value) => onChange(value, high)} className={NUMBER} />
      to
      <ChartNumberInput aria-label="x to" value={high} onValueChange={(value) => onChange(low, value)} className={NUMBER} />
    </span>
  );
}

/** y bounds left blank fit the curves. */
function BoundInputs({ low, high, onChange }: { low: number | undefined; high: number | undefined; onChange: (fields: Fields) => void }) {
  const field = (value: number | undefined, key: 'yMin' | 'yMax', label: string) => (
    <input
      aria-label={label}
      inputMode="decimal"
      placeholder="Auto"
      defaultValue={value === undefined ? '' : String(value)}
      key={`${key}:${value ?? ''}`}
      onBlur={(event) => {
        const raw = event.target.value.trim();
        if (raw === '') onChange({ [key]: undefined });
        else if (Number.isFinite(Number(raw))) onChange({ [key]: Number(raw) });
        else event.target.value = value === undefined ? '' : String(value);
      }}
      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
      className={cn(NUMBER, 'placeholder:text-muted-foreground/60')}
    />
  );
  return (
    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
      {field(low, 'yMin', 'y from')}
      to
      {field(high, 'yMax', 'y to')}
    </span>
  );
}
