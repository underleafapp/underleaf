'use client';

import * as React from 'react';
import { compileDrawingShapes, DRAWING_GRID } from '@underleaf/document-core/drawing-shapes';
import { cn } from '@/lib/utils';

const SIZES = [
  { label: 'S', size: 2 },
  { label: 'M', size: 3 },
  { label: 'L', size: 5 },
] as const;

/**
 * Strokes that spell `text` with its top-left corner at `at` (a fraction of the board, 0 to 1 each way).
 * The lettering is the one agents get from a `text` shape; the result is ordinary strokes with fresh ids,
 * so it can be erased, moved or undone like anything drawn by hand.
 */
export function textToStrokes(text: string, at: readonly [number, number], size: number, color: string, existing: readonly unknown[]): Record<string, unknown>[] {
  const content = text.trim();
  if (!content) return [];
  const compiled = compileDrawingShapes([{ kind: 'text', text: content, at: [at[0] * DRAWING_GRID.width, at[1] * DRAWING_GRID.height], size, color }]);
  const top = existing.reduce<number>((max, stroke) => {
    const id = (stroke as { id?: unknown } | null)?.id;
    return typeof id === 'number' && Number.isFinite(id) ? Math.max(max, Math.floor(id)) : max;
  }, 0);
  return compiled.map(({ shapeId: _shapeId, ...stroke }, index) => ({ ...stroke, id: top + 1 + index }));
}

/** Size picker and hint for the text tool; sits above the canvas while the drawing is being edited. */
export function DrawingTextButton({ active, size, onToggle, onSize }: { active: boolean; size: number; onToggle: () => void; onSize: (size: number) => void }) {
  return (
    <div data-underleaf-ui="" className="sd absolute -top-9 right-0 z-50 flex items-center gap-1 rounded-full bg-background/95 p-0.5 font-sans text-xs shadow-2xs ring-1 ring-line">
      <button type="button" aria-pressed={active} onClick={onToggle} className={cn('h-6 rounded-full px-2.5 font-medium transition-colors', active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-fill-hover hover:text-foreground')}>
        Text
      </button>
      {active && SIZES.map((option) => (
        <button key={option.label} type="button" aria-label={`Text size ${option.label}`} aria-pressed={size === option.size} onClick={() => onSize(option.size)} className={cn('size-6 rounded-full transition-colors', size === option.size ? 'bg-fill-selected text-foreground' : 'text-muted-foreground hover:bg-fill-hover')}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Covers the canvas while the text tool is on: a click opens a field there, Enter or leaving it writes the text. */
export function DrawingTextLayer({ size, color, onCommit }: { size: number; color: string; onCommit: (text: string, at: [number, number]) => void }) {
  const [pending, setPending] = React.useState<{ x: number; y: number } | null>(null);
  const [value, setValue] = React.useState('');
  const done = React.useRef(false);

  const finish = (commit: boolean) => {
    if (done.current || !pending) return;
    done.current = true;
    if (commit && value.trim()) onCommit(value, [pending.x, pending.y]);
    setPending(null);
    setValue('');
  };

  return (
    <div
      data-underleaf-ui=""
      className="absolute inset-0 z-30 cursor-text"
      onPointerDown={(event) => {
        if (pending || (event.target as HTMLElement).closest('input')) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;
        event.preventDefault();
        done.current = false;
        setPending({ x: Math.min(0.98, Math.max(0, (event.clientX - rect.left) / rect.width)), y: Math.min(0.98, Math.max(0, (event.clientY - rect.top) / rect.height)) });
      }}
    >
      {pending && (
        <input
          autoFocus
          aria-label="Drawing text"
          value={value}
          placeholder="Type, then Enter"
          onChange={(event) => setValue(event.target.value)}
          onBlur={() => finish(true)}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === 'Enter') finish(true);
            else if (event.key === 'Escape') finish(false);
          }}
          style={{ left: `${pending.x * 100}%`, top: `${pending.y * 100}%`, color, fontSize: `${size * 4.5}%`, minWidth: '8rem' }}
          className="absolute -translate-y-px rounded-sm border border-dashed border-ring bg-background/80 px-1 font-sans text-sm outline-none"
        />
      )}
    </div>
  );
}
