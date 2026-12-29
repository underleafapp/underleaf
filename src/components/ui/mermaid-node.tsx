import { useBufferedSource } from './use-buffered-source';
import { diagramMaxWidth, isNarrowDiagram } from '@/components/ui/mermaid-size';
import * as React from 'react';
import { PlateElement, useEditorRef, useReadOnly, withHOC } from 'platejs/react';
import { Code2, RefreshCw, AlertTriangle } from "@/components/ui/icons";
import { ResizableProvider } from '@platejs/resizable';
import { renderMermaid, type MermaidTheme } from '@/lib/mermaid';
import { resolveTheme } from '@underleaf/document-core/theme';
import { useViewPublishing } from '@/features/page-view/view-publishing';
import { cn } from '@/lib/utils';
import { useAgentEditing } from '@/features/local-agent/use-agent-editing';
import { FigureCaption } from './figure-caption';
import { BLOCK_EDIT_GROUP, BlockEditorPopover } from './block-editor-popover';
import { FigureFrame } from './figure-frame';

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
  const caption = typeof element.caption === 'string' ? element.caption : '';

  const [codeOpen, setCodeOpen] = React.useState(!element.source);
  const figureRef = React.useRef<HTMLElement>(null);
  const { value: localSource, update: updateSource, flush } = useBufferedSource(element, source, 500);
  const [preview, setPreview] = React.useState(source);
  React.useEffect(() => {
    if (localSource === source) return;
    const timer = window.setTimeout(() => setPreview(localSource), 350);
    return () => window.clearTimeout(timer);
  }, [localSource, source]);
  const renderSource = localSource === source ? source : preview;
  React.useEffect(() => setPreview(source), [source]);
  const [svgHtml, setSvgHtml] = React.useState<string | null>(null);
  const [renderError, setRenderError] = React.useState<string | null>(null);
  const [isRendering, setIsRendering] = React.useState(false);
  const agentEditingRef = React.useRef(false);
  agentEditingRef.current = agentEditing;
  // Only typing is delayed. External changes, including initial print, render immediately.
  React.useEffect(() => {
    let cancelled = false;
    const draw = async () => {
      if (!renderSource.trim()) {
        setSvgHtml(null);
        setRenderError('Empty diagram source');
        setIsRendering(false);
        return;
      }
      setIsRendering(true);
      setRenderError(null);
      try {
        const result = await renderMermaid(renderSource, theme, publishing ?? {}, narrow);
        if (!cancelled) setSvgHtml(result.svg);
      } catch {
        if (cancelled) return;
        // Keep the last good picture while the agent is writing.
        if (!agentEditingRef.current) setSvgHtml(null);
        setRenderError('The diagram could not be rendered. Check its syntax and try again.');
      } finally {
        if (!cancelled) setIsRendering(false);
      }
    };
    void draw();
    return () => { cancelled = true; };
  }, [renderSource, theme, lookKey]);

  const updateCaption = (newCaption: string) => {
    if (readOnly) return;
    const currentPath = editorRef.api.findPath(element);
    if (currentPath) {
      editorRef.tf.setNodes({ caption: newCaption }, { at: currentPath });
    }
  };


  const sized = element.width !== undefined && element.width !== null && element.width !== '';
  const maxWidth = svgHtml ? diagramMaxWidth(svgHtml) : undefined;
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
        'data-plate-open-context-menu': true,
      }}
      {...props}
    >
      <FigureFrame ref={figureRef} align={element.align} agentEditing={agentEditing} readOnly={readOnly} className={BLOCK_EDIT_GROUP} startSize={shownWidth}>
        <div className="w-full">
          {!readOnly && (
            <BlockEditorPopover open={codeOpen} onOpenChange={setCodeOpen} label="Edit diagram source" icon={<Code2 />} anchor={figureRef} className="w-[min(32rem,calc(100vw-1.5rem))]">
              <textarea
                value={localSource}
                onChange={(e) => updateSource(e.target.value)}
                onBlur={flush}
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
              <div data-underleaf-hint className="text-xs text-muted-foreground">Write Mermaid source to draw a diagram</div>
            ) : renderError && !(agentEditing && svgHtml) ? (
              <div className="flex flex-col items-center gap-1.5 text-destructive p-3 text-center" data-print-problem="This Mermaid diagram could not be drawn, so the PDF shows an error in its place. Check its syntax.">
                <AlertTriangle className="size-5" />
                <p className="text-xs font-medium">{renderError}</p>
              </div>
            ) : svgHtml ? (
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
                dangerouslySetInnerHTML={{ __html: svgHtml }}
              />
            ) : (
              <div className="text-xs text-muted-foreground">Rendering diagram…</div>
            )}
          </div>

          <FigureCaption name="Diagram caption" value={caption} onValueChange={updateCaption} readOnly={readOnly} />
        </div>
      </FigureFrame>
      {children}
    </PlateElement>
  );
}

export const MermaidElement = withHOC(ResizableProvider, MermaidElementBase);
