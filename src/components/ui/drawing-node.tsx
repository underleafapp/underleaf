'use client';

import * as React from 'react';
import 'drawesome/styles.css';
import { PlateElement, useEditorRef, useReadOnly, withHOC } from 'platejs/react';
import { ResizableProvider } from '@platejs/resizable';
import type { DrawHandle, Stroke } from 'drawesome';
import deepEqual from 'fast-deep-equal';
import { advanceStrokeIdCounter, DEFAULT_DRAWING_INK, DRAWING_BOARD, renderDrawingSvg, sanitizeStrokes } from '@/lib/drawing';
import { cn } from '@/lib/utils';
import { AgentEditingVeil } from './agent-editing-veil';
import { useAgentEditing } from '@/features/local-agent/use-agent-editing';
import { useViewPublishing } from '@/features/page-view/view-publishing';
import { resolveTheme } from '@underleaf/document-core/theme';
import { FigureCaption } from './figure-caption';
import { DrawingTextButton, DrawingTextLayer, textToStrokes } from './drawing-text-tool';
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
  const agentEditing = useAgentEditing(JSON.stringify(element));
  const drawingRef = React.useRef<DrawHandle | null>(null);

  const rawStrokes = element.strokes;
  const strokes = React.useMemo(() => sanitizeStrokes(rawStrokes), [rawStrokes]);
  const align = element.align === 'left' || element.align === 'right' ? element.align : 'center';
  const caption = typeof element.caption === 'string' ? element.caption : '';
  const figureRef = React.useRef<HTMLElement>(null);
  // At rest the block is the drawing as it prints. The canvas and its tools
  // exist only while it is being drawn on, and the tools sit below the block,
  // off the drawing itself.
  const [editing, setEditing] = React.useState(false);
  const isEditing = editing && !readOnly;
  const [textTool, setTextTool] = React.useState(false);
  const [textSize, setTextSize] = React.useState(3);

  React.useEffect(() => {
    if (!isEditing) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target || figureRef.current?.contains(target)) return;
      // The tools open their own menus outside the block.
      if (target.closest(DRAWING_TOOL_SELECTOR)) return;
      setEditing(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setEditing(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isEditing]);

  React.useEffect(() => {
    if (!isEditing) setTextTool(false);
  }, [isEditing]);

  React.useEffect(() => {
    advanceStrokeIdCounter(strokes);
  }, [strokes]);

  React.useEffect(() => {
    const drawing = drawingRef.current;
    // initialStrokes is used only on mount by drawesome. Synchronize external
    // Plate changes (undo, source edits, AI) without resetting canvas tools.
    if (drawing && !deepEqual(drawing.getStrokes(), strokes)) drawing.setStrokes(strokes);
  }, [strokes, isEditing]);

  // Default ink follows the page's text color, so a drawing on dark paper stays visible, as in print.
  const viewPublishing = useViewPublishing();
  const ink = React.useMemo(() => resolveTheme(viewPublishing).ink, [viewPublishing]);
  const previewSvg = React.useMemo(() => renderDrawingSvg(strokes, DRAWING_BOARD, { ink }).svg, [strokes, ink]);

  const handleChange = React.useCallback((nextStrokes: Stroke[]) => {
    if (readOnly || deepEqual(nextStrokes, strokes)) return;
    const currentPath = editorRef.api.findPath(element);
    if (currentPath) {
      editorRef.tf.setNodes({ strokes: nextStrokes }, { at: currentPath });
    }
  }, [editorRef, element, readOnly, strokes]);

  const addText = (text: string, at: [number, number]) => {
    const added = textToStrokes(text, at, textSize, DEFAULT_DRAWING_INK, strokes);
    if (added.length > 0) handleChange([...strokes, ...added] as Stroke[]);
  };

  const updateCaption = (caption: string) => {
    if (readOnly) return;
    const currentPath = editorRef.api.findPath(element);
    if (currentPath) {
      editorRef.tf.setNodes({ caption }, { at: currentPath });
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
      <figure ref={figureRef} className="group relative m-0 w-full cursor-default" contentEditable={false}>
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
            <div
              className={cn(
                'relative aspect-[4/3] w-full',
                isEditing && 'z-40 rounded-sm outline outline-1 outline-ring/50 outline-offset-2'
              )}
            >
              <DrawingFillStyles shapes={element.shapes} />
              {isEditing && (
                <>
                  <DrawingTextButton active={textTool} size={textSize} onToggle={() => setTextTool((on) => !on)} onSize={setTextSize} />
                  {textTool && <DrawingTextLayer size={textSize} color={ink} onCommit={addText} />}
                </>
              )}
              {isEditing ? (
                <React.Suspense fallback={<DrawingPreview svg={previewSvg} />}>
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
                    controls={{ minimize: false }}
                  />
                </React.Suspense>
              ) : readOnly ? (
                <DrawingPreview svg={previewSvg} />
              ) : (
                <button
                  type="button"
                  aria-label={strokes.length > 0 ? 'Edit drawing' : 'Start drawing'}
                  onClick={() => setEditing(true)}
                  className="group/drawing relative block size-full cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  <DrawingPreview svg={previewSvg} />
                  {strokes.length === 0 && (
                    <span className="absolute inset-0 flex items-center justify-center rounded-sm border border-dashed border-(--ul-rule,var(--border)) font-sans text-muted-foreground text-xs transition-colors group-hover/drawing:bg-muted/40 print:hidden">
                      Click to draw
                    </span>
                  )}
                </button>
              )}
            </div>

            <FigureCaption name="Drawing caption" value={caption} onValueChange={updateCaption} readOnly={readOnly} placeholder="Add a figure caption…" />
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

/** Menus and tooltips of the drawing tools, which render outside the block. */
const DRAWING_TOOL_SELECTOR = '.sd, [class*="Toolbar_"], [class*="ToolMenu_"], [class*="MorphBar_"], [class*="BarSlider_"], [class*="HexField_"]';

// Drawesome paints both the live canvas and the preview as filled paths. The
// shape compiler draws backgrounds as bands in the shape's fill color. Scope
// their palette to this drawing so the same color can be ink in another.
function DrawingFillStyles({ shapes }: { shapes: unknown }) {
  if (!Array.isArray(shapes)) return null;
  const fills = new Set<string>();
  for (const shape of shapes) {
    const fill = shape?.fill;
    // Only interpolate color literals, never arbitrary document text.
    if (typeof fill === 'string' && /^(?:#[a-f0-9]{3,8}|[a-z]+|(?:rgb|hsl)a?\([0-9.,% /]+\))$/i.test(fill)) fills.add(fill);
  }
  if (!fills.size) return null;
  const selectors = Array.from(fills, (fill) => `[fill="${fill}" i]`).join(',');
  return <style>{`@scope {
    :scope :is(.ul-drawing, .Draw_surface) :is(${selectors}) { --drawing-lightness: 0.33; --drawing-chroma: min(0.08, c * 1.25); }
  }`}</style>;
}

function DrawingPreview({ svg }: { svg: string }) {
  return <div className="ul-drawing svg-fit flex size-full items-center justify-center" dangerouslySetInnerHTML={{ __html: svg }} />;
}

export const DrawingElement = withHOC(ResizableProvider, DrawingElementBase);
