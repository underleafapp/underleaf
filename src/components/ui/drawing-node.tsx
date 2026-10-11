'use client';

import * as React from 'react';
import 'drawesome/styles.css';
import { PlateElement, useEditorRef, useReadOnly, withHOC } from 'platejs/react';
import { ResizableProvider } from '@platejs/resizable';
import type { DrawHandle, Stroke } from 'drawesome';
import deepEqual from 'fast-deep-equal';
import { advanceStrokeIdCounter, DRAWING_BOARD, renderDrawingSvg, sanitizeStrokes } from '@/lib/drawing';
import { cn } from '@/lib/utils';
import {
  mediaResizeHandleVariants,
  Resizable,
  ResizeHandle,
} from './resize-handle';

const DrawCanvas = React.lazy(() => import('drawesome').then((module) => ({ default: module.Draw })));

function DrawingElementBase({
  attributes,
  children,
  className,
  editor,
  element,
  ...props
}: React.ComponentProps<typeof PlateElement>) {
  const editorRef = useEditorRef();
  const readOnly = useReadOnly();
  const drawingRef = React.useRef<DrawHandle | null>(null);

  const rawStrokes = element.strokes;
  const strokes = React.useMemo(() => sanitizeStrokes(rawStrokes), [rawStrokes]);
  const align = element.align === 'left' || element.align === 'right' ? element.align : 'center';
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

  React.useEffect(() => {
    const drawing = drawingRef.current;
    // initialStrokes is used only on mount by drawesome. Synchronize external
    // Plate changes (undo, source edits, AI) without resetting canvas tools.
    if (drawing && !deepEqual(drawing.getStrokes(), strokes)) drawing.setStrokes(strokes);
  }, [strokes, shouldMountCanvas, readOnly]);

  const handleChange = React.useCallback((nextStrokes: Stroke[]) => {
    if (readOnly || deepEqual(nextStrokes, strokes)) return;
    const currentPath = editorRef.api.findPath(element);
    if (currentPath) {
      editorRef.tf.setNodes({ strokes: nextStrokes }, { at: currentPath });
    }
  }, [editorRef, element, readOnly, strokes]);

  const handleCaptionChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (readOnly) return;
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
      <figure className="group relative m-0 w-full cursor-default" contentEditable={false}>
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
            <div ref={canvasRef} className="relative aspect-[4/3] w-full">
              {readOnly ? (
                <div className="svg-fit flex size-full items-center justify-center" dangerouslySetInnerHTML={{ __html: renderDrawingSvg(strokes).svg }} />
              ) : shouldMountCanvas ? (
                <React.Suspense fallback={<div className="flex size-full items-center justify-center text-xs text-muted-foreground">Loading drawing canvas…</div>}>
                  <DrawCanvas
                    ref={drawingRef}
                    board={DRAWING_BOARD}
                    background="transparent"
                    initialStrokes={strokes}
                    onChange={handleChange}
                    className="drawing-canvas size-full"
                    placement="bottom"
                    shortcuts={false}
                    settings="tool"
                  />
                </React.Suspense>
              ) : (
                <div className="flex size-full items-center justify-center text-xs text-muted-foreground">Drawing canvas ready when visible</div>
              )}
            </div>

            <div className="mt-1">
              <input
                value={caption}
                readOnly={readOnly}
                onChange={handleCaptionChange}
                placeholder="Add a figure caption…"
                className="w-full bg-transparent text-center text-xs text-muted-foreground placeholder:text-muted-foreground/50 outline-none"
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

export const DrawingElement = withHOC(ResizableProvider, DrawingElementBase);
