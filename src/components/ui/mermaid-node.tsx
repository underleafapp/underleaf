'use client';

import * as React from 'react';
import { PlateElement, useEditorRef, useReadOnly, withHOC } from 'platejs/react';
import { Code2, RefreshCw, AlertTriangle } from "@/components/ui/icons";
import { ResizableProvider } from '@platejs/resizable';
import { renderMermaid, type MermaidTheme } from '@/lib/mermaid';
import { resolveTheme } from '@underleaf/document-core/theme';
import { useDocumentStore } from '@/editor/document/store';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/plate/button';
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

  const source = typeof element.source === 'string' ? element.source : 'graph TD\n  A[Start] --> B{Process}\n  B -->|Yes| C[Result]\n  B -->|No| D[Retry]';
  const theme = (element.theme as MermaidTheme) || 'default';
  // The diagram sits on the paper, so a default-theme diagram takes the document's look, as in the PDF.
  const publishing = useDocumentStore((state) => state.publishing);
  const lookKey = React.useMemo(() => JSON.stringify([resolveTheme(publishing), publishing?.fontFamily ?? null]), [publishing]);
  const align = element.align === 'left' || element.align === 'right' ? element.align : 'center';
  const caption = typeof element.caption === 'string' ? element.caption : '';

  const [codeOpen, setCodeOpen] = React.useState(!element.source);
  const [localSource, setLocalSource] = React.useState(source);
  const [svgHtml, setSvgHtml] = React.useState<string | null>(null);
  const [renderError, setRenderError] = React.useState<string | null>(null);
  const [isRendering, setIsRendering] = React.useState(false);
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
      const res = await renderMermaid(src, th, publishing ?? {});
      if (requestId === renderRequestRef.current) setSvgHtml(res.svg);
    } catch {
      if (requestId === renderRequestRef.current) {
        setSvgHtml(null);
        setRenderError('The diagram could not be rendered. Check its syntax and try again.');
      }
    } finally {
      if (requestId === renderRequestRef.current) setIsRendering(false);
    }
  }, [lookKey, publishing]);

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

  const sized = element.width !== undefined && element.width !== null && element.width !== '';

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
      <figure className="group/diagram group relative m-0 w-full cursor-default" contentEditable={false}>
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
            {codeOpen && (
              <div className="mb-3" data-underleaf-ui>
                <textarea
                  value={localSource}
                  onChange={(e) => updateSource(e.target.value)}
                  onBlur={() => persistSource(localSourceRef.current)}
                  placeholder="graph TD&#10;  A --> B"
                  rows={4}
                  readOnly={readOnly}
                  className="w-full resize-y rounded-md border border-border/60 bg-muted/35 p-2.5 font-mono text-xs text-foreground outline-none focus:border-border"
                  spellCheck={false}
                />
              </div>
            )}

            <div className="relative flex min-h-[96px] items-center justify-center overflow-x-auto py-2">
              {isRendering && (
                <RefreshCw
                  aria-label="Updating diagram"
                  className="absolute right-10 top-3 z-10 size-3 animate-spin text-muted-foreground"
                  data-underleaf-ui
                />
              )}
              {!readOnly && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={codeOpen ? 'Hide Mermaid source' : 'Edit Mermaid source'}
                  aria-pressed={codeOpen}
                  title={codeOpen ? 'Hide Mermaid source' : 'Edit Mermaid source'}
                  data-underleaf-ui
                  data-plate-prevent-deselect
                  data-plate-prevent-unselect
                  onClick={() => setCodeOpen((open) => !open)}
                  className={cn('absolute right-1 top-1 z-10 size-7 rounded-md bg-background/85 text-muted-foreground backdrop-blur-sm transition-opacity duration-150 hover:bg-muted hover:text-foreground', !codeOpen && 'opacity-0 focus-visible:opacity-100 group-hover/diagram:opacity-100 max-md:opacity-100')}
                >
                  <Code2 className="size-4" />
                </Button>
              )}

              {!localSource.trim() ? (
                // Clearing the source to start again is not an error.
                <div className="text-xs text-muted-foreground">Write Mermaid source to draw a diagram</div>
              ) : renderError ? (
                <div className="flex flex-col items-center gap-1.5 text-destructive p-3 text-center">
                  <AlertTriangle className="size-5" />
                  <p className="text-xs font-medium">{renderError}</p>
                </div>
              ) : svgHtml ? (
                <div
                  className={cn(
                    'w-full flex justify-center [&>svg]:max-w-full [&>svg]:h-auto',
                    // Unsized diagrams keep their natural size, as print draws them; a resized one fills its frame.
                    sized ? '[&>svg]:w-full' : '[&>svg]:w-auto',
                  )}
                  dangerouslySetInnerHTML={{ __html: svgHtml }}
                />
              ) : (
                <div className="text-xs text-muted-foreground">Rendering diagram…</div>
              )}
            </div>

            <div className="mt-1">
              <input
                value={caption}
                onChange={(e) => updateCaption(e.target.value)}
                placeholder={readOnly ? undefined : 'Add a caption'}
                readOnly={readOnly}
                className="w-full bg-transparent text-center text-xs text-muted-foreground outline-none placeholder:text-transparent focus:placeholder:text-muted-foreground/50 group-hover/diagram:placeholder:text-muted-foreground/50"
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

export const MermaidElement = withHOC(ResizableProvider, MermaidElementBase);
