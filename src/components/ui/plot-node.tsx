'use client';

import * as React from 'react';
import { PlateElement, useEditorRef, useReadOnly, withHOC } from 'platejs/react';
import { ResizableProvider } from '@platejs/resizable';
import { normalizePlotData, plotFunctionErrors, type PlotFunction } from '@underleaf/document-export/function-plot-svg';
import { DEFAULT_CHART_PALETTE, chartColor } from '@/lib/chart-model';
import { FunctionGraph, Plus, Trash2 } from '@/components/ui/icons';
import { Button } from '@/components/ui/plate/button';
import { cn } from '@/lib/utils';
import { ChartNumberInput } from './chart-number-input';
import { PlotPreview } from './plot-preview';
import { mediaResizeHandleVariants, Resizable, ResizeHandle } from './resize-handle';

const MAX_FUNCTIONS = 8;
const FIELD = 'rounded border border-border bg-background px-1.5 py-0.5 text-xs text-foreground';

/** A function field. Every keystroke is saved; one that does not read yet shows its error beneath. */
function ExpressionInput({ value, error, onCommit, ...props }: Omit<React.ComponentProps<'input'>, 'value' | 'onChange'> & {
  value: string;
  error?: string;
  onCommit: (value: string) => void;
}) {
  const [text, setText] = React.useState(value);
  React.useEffect(() => setText(value), [value]);
  return (
    <input
      {...props}
      type="text"
      spellCheck={false}
      autoComplete="off"
      value={text}
      aria-invalid={error ? true : undefined}
      onChange={(event) => {
        setText(event.target.value);
        onCommit(event.target.value);
      }}
      className={cn(FIELD, 'min-w-0 flex-1 font-mono', error && 'border-destructive')}
    />
  );
}

/** A bound left blank fits the curves ("Auto"). */
function BoundInput({ value, onValueChange, label }: { value: number | undefined; onValueChange: (value: number | undefined) => void; label: string }) {
  const [text, setText] = React.useState(value === undefined ? '' : String(value));
  React.useEffect(() => setText(value === undefined ? '' : String(value)), [value]);
  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={label}
      placeholder="Auto"
      value={text}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        if (next.trim() === '') onValueChange(undefined);
        else if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(next.trim()) && Number.isFinite(Number(next))) onValueChange(Number(next));
      }}
      className={cn(FIELD, 'w-16')}
    />
  );
}

function PlotElementBase({
  attributes,
  children,
  className,
  editor,
  element,
  ...props
}: React.ComponentProps<typeof PlateElement>) {
  const editorRef = useEditorRef();
  const readOnly = useReadOnly();
  const [isEditing, setIsEditing] = React.useState(false);

  const model = normalizePlotData(element);
  const functions: PlotFunction[] = model.functions;
  const errors = plotFunctionErrors(model);
  const align = element.align === 'left' || element.align === 'right' ? element.align : 'center';
  const caption = typeof element.caption === 'string' ? element.caption : '';

  const setFields = (fields: Record<string, unknown>) => {
    if (readOnly) return;
    const path = editorRef.api.findPath(element);
    if (!path) return;
    const unset = Object.keys(fields).filter((key) => fields[key] === undefined);
    const set = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
    editorRef.tf.withoutNormalizing(() => {
      if (Object.keys(set).length) editorRef.tf.setNodes(set, { at: path });
      if (unset.length) editorRef.tf.unsetNodes(unset, { at: path });
    });
  };

  const setFunctions = (next: PlotFunction[]) => setFields({ functions: next });
  const setExpression = (index: number, expression: string) =>
    setFunctions(functions.map((fn, i) => (i === index ? { ...fn, expression } : fn)));
  const addFunction = () => setFunctions([...functions, { expression: '' }]);
  const removeFunction = (index: number) => setFunctions(functions.filter((_, i) => i !== index));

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
      <figure className="group/plot group relative m-0 w-full cursor-default" contentEditable={false}>
        <Resizable align={align} className="group" options={{ align, maxWidth: '100%', minWidth: 92, readOnly }}>
          <ResizeHandle className={mediaResizeHandleVariants({ direction: 'left' })} options={{ direction: 'left' }} />
          <div className="w-full">
            {!readOnly && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={isEditing ? 'Hide functions' : 'Edit functions'}
                aria-pressed={isEditing}
                title={isEditing ? 'Hide functions' : 'Edit functions'}
                data-underleaf-ui
                data-plate-prevent-deselect
                data-plate-prevent-unselect
                onClick={() => setIsEditing((editing) => !editing)}
                className={cn('absolute right-1 top-1 z-10 size-7 rounded-md bg-background/85 text-muted-foreground backdrop-blur-sm transition-opacity duration-150 hover:bg-muted hover:text-foreground', !isEditing && 'opacity-0 focus-visible:opacity-100 group-hover/plot:opacity-100 max-md:opacity-100')}
              >
                <FunctionGraph className="size-4" />
              </Button>
            )}

            {isEditing && !readOnly && (
              <div className="mb-3 space-y-2 text-xs" data-underleaf-ui>
                {functions.map((fn, index) => (
                  <div key={index}>
                    <div className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className="h-0.5 w-4 shrink-0 rounded-full"
                        style={{ backgroundColor: chartColor({ data: [], ...(fn.color ? { color: fn.color } : {}) }, index, DEFAULT_CHART_PALETTE) }}
                      />
                      <span className="shrink-0 font-mono text-muted-foreground">y =</span>
                      <ExpressionInput
                        value={fn.expression}
                        error={errors[index]}
                        aria-label={`Function ${index + 1}`}
                        placeholder="sin(x)"
                        onCommit={(value) => setExpression(index, value)}
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-6"
                        aria-label={`Remove function ${index + 1}`}
                        disabled={functions.length <= 1}
                        onClick={() => removeFunction(index)}
                      >
                        <Trash2 className="size-3" />
                      </Button>
                    </div>
                    {errors[index] && <p className="mt-0.5 pl-12 text-destructive">{errors[index]}</p>}
                  </div>
                ))}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <Button variant="outline" size="sm" onClick={addFunction} disabled={functions.length >= MAX_FUNCTIONS} className="gap-1">
                    <Plus className="size-3" />Add function
                  </Button>
                  <label className="flex items-center gap-1.5 text-muted-foreground">
                    x from
                    <ChartNumberInput value={model.xMin} aria-label="x from" onValueChange={(xMin) => setFields({ xMin })} className={cn(FIELD, 'w-16')} />
                    to
                    <ChartNumberInput value={model.xMax} aria-label="x to" onValueChange={(xMax) => setFields({ xMax })} className={cn(FIELD, 'w-16')} />
                  </label>
                  <label className="flex items-center gap-1.5 text-muted-foreground">
                    y from
                    <BoundInput value={model.yMin} label="y from" onValueChange={(yMin) => setFields({ yMin })} />
                    to
                    <BoundInput value={model.yMax} label="y to" onValueChange={(yMax) => setFields({ yMax })} />
                  </label>
                </div>
                <p className="text-muted-foreground">
                  Write a function of x: <span className="font-mono">x^2 - 3x</span>, <span className="font-mono">2sin(x)</span>, <span className="font-mono">e^(-x)</span>, <span className="font-mono">sqrt(|x|)</span>, <span className="font-mono">ln(x)</span>.
                </p>
              </div>
            )}

            <PlotPreview element={element} />

            <div className="mt-1">
              <input
                value={caption}
                readOnly={readOnly}
                onChange={(event) => setFields({ caption: event.target.value })}
                aria-label="Graph caption"
                placeholder={readOnly ? undefined : 'Add a caption'}
                className="w-full bg-transparent text-center text-xs text-muted-foreground outline-none placeholder:text-transparent focus:placeholder:text-muted-foreground/50 group-hover/plot:placeholder:text-muted-foreground/50"
              />
            </div>
          </div>
          <ResizeHandle className={mediaResizeHandleVariants({ direction: 'right' })} options={{ direction: 'right' }} />
        </Resizable>
      </figure>
      {children}
    </PlateElement>
  );
}

export const PlotElement = withHOC(ResizableProvider, PlotElementBase);
