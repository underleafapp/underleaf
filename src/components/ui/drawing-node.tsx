'use client';

import * as React from 'react';
import { PlateElement, useEditorRef } from 'platejs/react';
import type { Path } from 'platejs';
import { Draw, type Stroke } from 'drawesome';
import { advanceStrokeIdCounter, DRAWING_BOARD, sanitizeStrokes } from '@/lib/drawing';
import { cn } from '@/lib/utils';

export function DrawingElement({
  attributes,
  children,
  className,
  editor,
  element,
  ...props
}: React.ComponentProps<typeof PlateElement>) {
  const editorRef = useEditorRef();
  const path = editor?.api.findPath(element) as Path | undefined;

  const rawStrokes = element.strokes;
  const strokes = React.useMemo(() => sanitizeStrokes(rawStrokes), [rawStrokes]);
  const caption = typeof element.caption === 'string' ? element.caption : '';

  React.useEffect(() => {
    advanceStrokeIdCounter(strokes);
  }, [strokes]);

  const handleChange = React.useCallback((nextStrokes: Stroke[]) => {
    if (path) {
      editorRef.tf.setNodes({ strokes: nextStrokes }, { at: path });
    }
  }, [editorRef, path]);

  const handleCaptionChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (path) {
      editorRef.tf.setNodes({ caption: e.target.value }, { at: path });
    }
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
      <div className="rounded-xl border border-border/80 bg-card overflow-hidden shadow-xs">
        <div className="flex items-center justify-between border-b border-border/60 bg-muted/40 px-3.5 py-2">
          <span className="text-xs font-semibold tracking-wide text-foreground">Drawing Canvas</span>
        </div>

        <div className="relative h-[340px] w-full bg-background/50 overflow-hidden">
          <Draw
            board={DRAWING_BOARD}
            initialStrokes={strokes}
            onChange={handleChange}
            className="size-full"
            placement="bottom"
          />
        </div>

        <div className="border-t border-border/40 px-3.5 py-1.5 bg-muted/20">
          <input
            value={caption}
            onChange={handleCaptionChange}
            placeholder="Add a figure caption…"
            className="w-full bg-transparent text-xs text-muted-foreground placeholder:text-muted-foreground/50 outline-none"
          />
        </div>
      </div>
      {children}
    </PlateElement>
  );
}
