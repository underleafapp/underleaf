import * as React from 'react';
import 'drawesome/styles.css';
import { PlateElement, useEditorRef, useReadOnly, withHOC } from 'platejs/react';
import { ResizableProvider } from '@platejs/resizable';
import { Draw as DrawCanvas, type DrawHandle, type Stroke } from 'drawesome';
import deepEqual from 'fast-deep-equal';
import { advanceStrokeIdCounter, DEFAULT_DRAWING_INK, drawingBoard, MAX_BOARD_HEIGHT, MIN_BOARD_HEIGHT, renderDrawingSvg, sanitizeStrokes } from '@/lib/drawing';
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
  const [dragHeight, setDragHeight] = React.useState<number>();
  const height = dragHeight ?? element.boardHeight;
  const board = React.useMemo(() => drawingBoard(height), [height]);
  const previewSvg = React.useMemo(() => renderDrawingSvg(strokes, board, { ink }).svg, [strokes, board, ink]);

  const commitHeight = (boardHeight: number) => {
    setDragHeight(undefined);
    if (readOnly || boardHeight === drawingBoard(element.boardHeight).h) return;
    const at = editorRef.api.findPath(element);
    if (at) editorRef.tf.setNodes({ boardHeight }, { at });
  };

  const handleChange = (nextStrokes: Stroke[]) => {
    if (readOnly || deepEqual(nextStrokes, strokes)) return;
    const currentPath = editorRef.api.findPath(element);
    if (currentPath) {
      editorRef.tf.setNodes({ strokes: nextStrokes }, { at: currentPath });
    }
  };

  const addText = (text: string, at: [number, number]) => {
    if (readOnly) return;
    void textToStrokes(text, at, textSize, DEFAULT_DRAWING_INK, strokes, board.h).then((added) => {
      if (added.length === 0) return;
      const currentPath = editorRef.api.findPath(element);
      if (!currentPath) return;
      const live = editorRef.api.node(currentPath)?.[0];
      const existing = sanitizeStrokes(live?.strokes ?? strokes);
      const top = existing.reduce((max, stroke) => Math.max(max, Math.floor(stroke.id)), 0);
      const renumbered = added.map((stroke, index) => ({ ...stroke, id: top + 1 + index }));
      editorRef.tf.setNodes({ strokes: [...existing, ...renumbered] as Stroke[] }, { at: currentPath });
    });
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
                'relative w-full',
                isEditing && 'z-40 rounded-sm outline outline-1 outline-ring/50 outline-offset-2'
              )}
              style={{ aspectRatio: `${board.w} / ${board.h}` }}
            >
              <DrawingFillStyles shapes={element.shapes} />
              {isEditing && (
                <>
                  <DrawingTextButton active={textTool} size={textSize} onToggle={() => setTextTool((on) => !on)} onSize={setTextSize} />
                  {textTool && <DrawingTextLayer size={textSize} color={ink} onCommit={addText} />}
                </>
              )}
              {isEditing ? (
                <DrawCanvas
                  ref={drawingRef}
                  board={board}
                  background="transparent"
                  initialStrokes={strokes}
                  onChange={handleChange}
                  className="drawing-canvas size-full"
                  placement="bottom"
                  shortcuts={false}
                  settings="tool"
                  controls={{ minimize: false }}
                />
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
              {!readOnly && <HeightHandle height={board.h} preview={setDragHeight} commit={commitHeight} />}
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

function HeightHandle({ height, preview, commit }: {
  height: number;
  preview: (height: number | undefined) => void;
  commit: (height: number) => void;
}) {
  const drag = React.useRef<{ id: number; y: number; height: number; unitsPerPixel: number } | null>(null);
  const resize = (event: React.PointerEvent, finished: boolean) => {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    const next = drawingBoard(start.height + (event.clientY - start.y) * start.unitsPerPixel).h;
    if (!finished) return preview(next);
    drag.current = null;
    commit(next);
  };
  return (
    <div
      data-underleaf-ui=""
      role="slider"
      tabIndex={0}
      aria-label="Drawing height"
      aria-orientation="vertical"
      aria-valuemin={MIN_BOARD_HEIGHT}
      aria-valuemax={MAX_BOARD_HEIGHT}
      aria-valuenow={height}
      className="absolute -bottom-1.5 left-1/2 z-50 flex h-3 w-12 -translate-x-1/2 touch-none cursor-row-resize items-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 active:opacity-100 after:h-1 after:w-full after:rounded-full after:bg-foreground/25 hover:after:bg-foreground/45 print:hidden"
      onPointerDown={(event) => {
        const pixels = event.currentTarget.parentElement?.getBoundingClientRect().height;
        if (!pixels || event.button !== 0 || drag.current) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { id: event.pointerId, y: event.clientY, height, unitsPerPixel: height / pixels };
      }}
      onPointerMove={(event) => resize(event, false)}
      onPointerUp={(event) => resize(event, true)}
      onLostPointerCapture={(event) => {
        if (drag.current?.id !== event.pointerId) return;
        drag.current = null;
        preview(undefined);
      }}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 1 : 10;
        const next = { ArrowUp: height - step, ArrowDown: height + step, Home: MIN_BOARD_HEIGHT, End: MAX_BOARD_HEIGHT }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        commit(drawingBoard(next).h);
      }}
    />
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
