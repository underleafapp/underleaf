'use client';

import * as React from 'react';
import { PlateElement, useEditorRef } from 'platejs/react';
import type { Stroke } from 'drawesome';
import { advanceStrokeIdCounter, DRAWING_BOARD, sanitizeStrokes } from '@/lib/drawing';
import { cn } from '@/lib/utils';

const DrawCanvas = React.lazy(() => import('drawesome').then((module) => ({ default: module.Draw })));

export function DrawingElement({
  attributes,
  children,
  className,
  editor,
  element,
  ...props
}: React.ComponentProps<typeof PlateElement>) {
  const editorRef = useEditorRef();

  const rawStrokes = element.strokes;
  const strokes = React.useMemo(() => sanitizeStrokes(rawStrokes), [rawStrokes]);
  const caption = typeof element.caption === 'string' ? element.caption : '';
  const canvasRef = React.useRef<HTMLDivElement>(null);
  const [shouldMountCanvas, setShouldMountCanvas] = React.useState(false);

  React.useEffect(() => {
    const target = canvasRef.current;
    if (!target) return;
    if (typeof IntersectionObserver === 'undefined') {
      setShouldMountCanvas(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      setShouldMountCanvas(true);
      observer.disconnect();
    }, { rootMargin: '480px 0px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  React.useEffect(() => {
    advanceStrokeIdCounter(strokes);
  }, [strokes]);

  const handleChange = React.useCallback((nextStrokes: Stroke[]) => {
    const currentPath = editorRef.api.findPath(element);
    if (currentPath) {
      editorRef.tf.setNodes({ strokes: nextStrokes }, { at: currentPath });
    }
  }, [editorRef, element]);

  const handleCaptionChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const currentPath = editorRef.api.findPath(element);
    if (currentPath) {
      editorRef.tf.setNodes({ caption: e.target.value }, { at: currentPath });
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

        <div ref={canvasRef} className="relative h-[340px] w-full bg-background/50 overflow-hidden">
          {shouldMountCanvas ? (
            <React.Suspense fallback={<div className="flex size-full items-center justify-center text-xs text-muted-foreground">Loading drawing canvas…</div>}>
              <DrawCanvas
                board={DRAWING_BOARD}
                initialStrokes={strokes}
                onChange={handleChange}
                className="size-full"
                placement="bottom"
              />
            </React.Suspense>
          ) : (
            <div className="flex size-full items-center justify-center text-xs text-muted-foreground">Drawing canvas ready when visible</div>
          )}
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
