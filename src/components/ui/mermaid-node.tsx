'use client';

import { diagramMaxWidth, isNarrowDiagram } from '@/components/ui/mermaid-size';
import * as React from 'react';
import { PlateElement, useEditorRef, useReadOnly, withHOC } from 'platejs/react';
import { Code2, RefreshCw, AlertTriangle } from "@/components/ui/icons";
import { ResizableProvider } from '@platejs/resizable';
import { renderMermaid, type MermaidTheme } from '@/lib/mermaid';
import { resolveTheme } from '@underleaf/document-core/theme';
import { useViewPublishing } from '@/features/page-view/view-publishing';
import { cn } from '@/lib/utils';
import { AgentEditingVeil } from './agent-editing-veil';
import { useAgentEditing } from '@/features/local-agent/use-agent-editing';
import { FigureCaption } from './figure-caption';
import { BLOCK_EDIT_GROUP, BlockEditorPopover } from './block-editor-popover';
import {
  mediaResizeHandleVariants,
  Resizable,
  ResizeHandle,
} from './resize-handle';

function MermaidElementBase({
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

  const source = typeof element.source === 'string' ? element.source : 'graph TD\n  A[Start] --> B{Process}\n  B -->|Yes| C[Result]\n  B -->|No| D[Retry]';
  const theme = (element.theme as MermaidTheme) || 'default';
  // The diagram sits on the paper, so a default-theme diagram takes the document's look, as in the PDF.
  const publishing = useViewPublishing();
  const narrow = isNarrowDiagram(element.width);
  // What the drawing depends on besides its source and theme.
  const lookKey = React.useMemo(() => JSON.stringify([resolveTheme(publishing), narrow]), [publishing, narrow]);
  const align = element.align === 'left' || element.align === 'right' ? element.align : 'center';
  const caption = typeof element.caption === 'string' ? element.caption : '';

  const [codeOpen, setCodeOpen] = React.useState(!element.source);
  const figureRef = React.useRef<HTMLElement>(null);
  const [localSource, setLocalSource] = React.useState(source);
  const [svgHtml, setSvgHtml] = React.useState<string | null>(null);
  const [renderError, setRenderError] = React.useState<string | null>(null);
  const [isRendering, setIsRendering] = React.useState(false);
  const agentEditingRef = React.useRef(false);
  agentEditingRef.current = agentEditing;
  const renderRequestRef = React.useRef(0);
  const renderTimerRef = React.useRef<number | null>(null);
  const localSourceRef = React.useRef(source);
  const persistedSourceRef = React.useRef(source);
  const lastRenderedInputRef = React.useRef<string | null>(null);

  const persistSource = React.useCallback((nextSource: string) => {
    if (nextSource === persistedSourceRef.current) return;
    const currentPath = editorRef.api.findPath(element);
    if (currentPath) {
      editorRef.tf.setNodes({ source: nextSource }, { at: currentPath });
      persistedSourceRef.current = nextSource;
    }
  }, [editorRef, element]);

  const renderDiagram = React.useCallback(async (src: string, th: MermaidTheme) => {
    const requestId = ++renderRequestRef.current;
    lastRenderedInputRef.current = `${src}\u0000${th}\u0000${lookKey}`;
    if (!src.trim()) {
      setSvgHtml(null);
      setRenderError('Empty diagram source');
      setIsRendering(false);
      return;
    }
    setIsRendering(true);
    setRenderError(null);
    try {
      const res = await renderMermaid(src, th, publishing ?? {}, narrow);
      if (requestId === renderRequestRef.current) setSvgHtml(res.svg);
    } catch {
      if (requestId === renderRequestRef.current) {
        // A half-written diagram from the Agent keeps the last good picture; the veil covers the wait.
        if (!agentEditingRef.current) setSvgHtml(null);
        setRenderError('The diagram could not be rendered. Check its syntax and try again.');
      }
    } finally {
      if (requestId === renderRequestRef.current) setIsRendering(false);
    }
  }, [lookKey, narrow, publishing]);

  const scheduleRender = React.useCallback((nextSource: string, nextTheme: MermaidTheme, delayMs: number) => {
    if (renderTimerRef.current !== null) window.clearTimeout(renderTimerRef.current);
    renderTimerRef.current = window.setTimeout(() => {
      renderTimerRef.current = null;
      void renderDiagram(nextSource, nextTheme);
    }, delayMs);
  }, [renderDiagram]);

  React.useEffect(() => {
    // Ignore the echo produced by our debounced setNodes call. A genuinely
    // external update (AI, undo, collaboration) replaces the local buffer.
    if (source !== persistedSourceRef.current) {
      persistedSourceRef.current = source;
      localSourceRef.current = source;
      setLocalSource(source);
    }
    const sourceToRender = localSourceRef.current;
    const renderKey = `${sourceToRender}\u0000${theme}\u0000${lookKey}`;
    if (lastRenderedInputRef.current !== renderKey) {
      lastRenderedInputRef.current = renderKey;
      void renderDiagram(sourceToRender, theme);
    }
  }, [source, theme, lookKey, renderDiagram]);

  React.useEffect(() => () => {
    if (renderTimerRef.current !== null) window.clearTimeout(renderTimerRef.current);
    // Navigation immediately after typing must not discard diagram source.
    persistSource(localSourceRef.current);
  }, [persistSource]);

  const updateSource = (newSource: string) => {
    if (readOnly) return;
    setLocalSource(newSource);
    localSourceRef.current = newSource;
    // Coalescing keystrokes keeps typing smooth and still persists the final
    // source shortly after the user pauses.
    scheduleRender(newSource, theme, 350);
  };

  React.useEffect(() => {
    if (localSource === persistedSourceRef.current) return;
    const timer = window.setTimeout(() => persistSource(localSource), 500);
    return () => window.clearTimeout(timer);
  }, [localSource, persistSource]);

  const updateCaption = (newCaption: string) => {
    if (readOnly) return;
    const currentPath = editorRef.api.findPath(element);
    if (currentPath) {
      editorRef.tf.setNodes({ caption: newCaption }, { at: currentPath });
    }
  };

  const shownSvg = svgHtml;

  const sized = element.width !== undefined && element.width !== null && element.width !== '';
  const maxWidth = shownSvg ? diagramMaxWidth(shownSvg) : undefined;
  // An unsized diagram is drawn at its natural size inside a full-width frame: a resize starts from the drawing's width.
  const shownWidth = () => {
    if (sized) return undefined;
    const drawing = figureRef.current?.querySelector<SVGSVGElement>('.ul-diagram-drawing > svg');
    const box = drawing?.parentElement;
    if (!drawing || !box || box.offsetWidth === 0) return undefined;
    return drawing.getBoundingClientRect().width / (box.getBoundingClientRect().width / box.offsetWidth || 1);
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
            startSize={shownWidth}
          />
          <div className="w-full">
            {!readOnly && (
              <BlockEditorPopover open={codeOpen} onOpenChange={setCodeOpen} label="Edit diagram source" icon={<Code2 />} anchor={figureRef} className="w-[min(32rem,calc(100vw-1.5rem))]">
                <textarea
                  value={localSource}
                  onChange={(e) => updateSource(e.target.value)}
                  onBlur={() => persistSource(localSourceRef.current)}
                  placeholder="graph TD&#10;  A --> B"
                  rows={10}
                  aria-label="Mermaid source"
                  autoFocus
                  // Opening the source puts the caret after the last line, ready to add to it.
                  onFocus={(e) => { const end = e.currentTarget.value.length; e.currentTarget.setSelectionRange(end, end); }}
                  className="block w-full resize-y rounded-md border border-line bg-muted/35 p-2.5 font-mono text-xs leading-relaxed text-foreground outline-none focus:border-line-strong"
                  spellCheck={false}
                />
                {renderError && localSource.trim() ? <p role="status" className="mt-1.5 text-destructive">{renderError}</p> : null}
              </BlockEditorPopover>
            )}

            <div className={cn(
                'relative flex items-center justify-center overflow-x-auto',
                // A drawn diagram takes exactly its print height; the empty and error states get room.
                !(svgHtml && localSource.trim() && !renderError) && 'min-h-[96px] py-2',
              )}>
              {isRendering && !agentEditing && (
                <RefreshCw
                  aria-label="Updating diagram"
                  className="absolute right-10 top-3 z-10 size-3 animate-spin text-muted-foreground"
                  data-underleaf-ui
                />
              )}
              {!localSource.trim() ? (
                // Clearing the source to start again is not an error.
                <div className="text-xs text-muted-foreground">Write Mermaid source to draw a diagram</div>
              ) : renderError && !(agentEditing && svgHtml) ? (
                <div className="flex flex-col items-center gap-1.5 text-destructive p-3 text-center" data-print-problem="This Mermaid diagram could not be drawn, so the PDF shows an error in its place. Check its syntax.">
                  <AlertTriangle className="size-5" />
                  <p className="text-xs font-medium">{renderError}</p>
                </div>
              ) : shownSvg ? (
                <div
                  className={cn(
                    'ul-diagram-drawing w-full flex justify-center [&>svg]:max-w-full [&>svg]:h-auto',
                    // Unsized diagrams keep their natural size, as print draws them (shrunk and capped in height the same way,
                    // so the page view takes the PDF's room); a resized one fills its frame at the width it was given.
                    // Whatever its size, a diagram is never taller than one page's text block less room for its caption
                    // (`--ul-content-h`, the sheet's): a tall flowchart scales down to fit a page instead of running across
                    // the gap. The editor's page is what prints, so the PDF gets the same.
                    sized
                      ? '[&>svg]:w-full [&>svg]:max-h-[calc(var(--ul-content-h,100vh)-5rem)]'
                      : maxWidth === undefined
                        ? '[&>svg]:max-h-[min(26rem,calc(var(--ul-content-h,100vh)-5rem))] [&>svg]:w-auto'
                        : '[&>svg]:w-[min(100%,var(--ul-diagram-max))] [&>svg]:max-h-[calc(var(--ul-content-h,100vh)-5rem)]',
                  )}
                  style={!sized && maxWidth !== undefined ? ({ '--ul-diagram-max': `${maxWidth}px` } as React.CSSProperties) : undefined}
                  dangerouslySetInnerHTML={{ __html: shownSvg }}
                />
              ) : (
                <div className="text-xs text-muted-foreground">Rendering diagram…</div>
              )}
            </div>

            <FigureCaption name="Diagram caption" value={caption} onValueChange={updateCaption} readOnly={readOnly} />
          </div>
          <ResizeHandle
            className={mediaResizeHandleVariants({ direction: 'right' })}
            options={{ direction: 'right' }}
            startSize={shownWidth}
          />
        </Resizable>
      </figure>
      {children}
    </PlateElement>
  );
}

export const MermaidElement = withHOC(ResizableProvider, MermaidElementBase);
