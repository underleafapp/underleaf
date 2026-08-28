'use client';

import * as React from 'react';
import { PlateElement, useEditorRef } from 'platejs/react';
import { Code2, RefreshCw, AlertTriangle } from 'lucide-react';
import { renderMermaid, type MermaidTheme } from '@/lib/mermaid';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/plate/button';

const THEMES: MermaidTheme[] = ['default', 'neutral', 'forest', 'dark'];

export function MermaidElement({
  attributes,
  children,
  className,
  editor,
  element,
  ...props
}: React.ComponentProps<typeof PlateElement>) {
  const editorRef = useEditorRef();

  const source = typeof element.source === 'string' ? element.source : 'graph TD\n  A[Start] --> B{Process}\n  B -->|Yes| C[Result]\n  B -->|No| D[Retry]';
  const theme = (element.theme as MermaidTheme) || 'default';
  const caption = typeof element.caption === 'string' ? element.caption : '';

  const [codeOpen, setCodeOpen] = React.useState(!element.source);
  const [localSource, setLocalSource] = React.useState(source);
  const [svgHtml, setSvgHtml] = React.useState<string | null>(null);
  const [renderError, setRenderError] = React.useState<string | null>(null);
  const [isRendering, setIsRendering] = React.useState(false);

  const renderDiagram = React.useCallback(async (src: string, th: MermaidTheme) => {
    if (!src.trim()) {
      setSvgHtml(null);
      setRenderError('Empty diagram source');
      return;
    }
    setIsRendering(true);
    setRenderError(null);
    try {
      const res = await renderMermaid(src, th);
      setSvgHtml(res.svg);
    } catch (err: unknown) {
      setRenderError(err instanceof Error ? err.message : 'Invalid Mermaid syntax');
    } finally {
      setIsRendering(false);
    }
  }, []);

  React.useEffect(() => {
    setLocalSource(source);
    void renderDiagram(source, theme);
  }, [source, theme, renderDiagram]);

  const updateSource = (newSource: string) => {
    setLocalSource(newSource);
    const currentPath = editorRef.api.findPath(element);
    if (currentPath) {
      editorRef.tf.setNodes({ source: newSource }, { at: currentPath });
    }
    void renderDiagram(newSource, theme);
  };

  const updateTheme = (newTheme: MermaidTheme) => {
    const currentPath = editorRef.api.findPath(element);
    if (currentPath) {
      editorRef.tf.setNodes({ theme: newTheme }, { at: currentPath });
    }
    void renderDiagram(localSource, newTheme);
  };

  const updateCaption = (newCaption: string) => {
    const currentPath = editorRef.api.findPath(element);
    if (currentPath) {
      editorRef.tf.setNodes({ caption: newCaption }, { at: currentPath });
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
        {/* Header controls */}
        <div className="flex items-center justify-between border-b border-border/60 bg-muted/40 px-3.5 py-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold tracking-wide text-foreground">Mermaid Diagram</span>
            {isRendering && <RefreshCw className="size-3 animate-spin text-muted-foreground" />}
          </div>
          <div className="flex items-center gap-1.5">
            <select
              value={theme}
              onChange={(e) => updateTheme(e.target.value as MermaidTheme)}
              className="rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground outline-none"
              title="Diagram theme"
            >
              {THEMES.map((t) => (
                <option key={t} value={t}>
                  {t.charAt(0).toUpperCase() + t.slice(1)}
                </option>
              ))}
            </select>
            <Button
              variant={codeOpen ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => setCodeOpen(!codeOpen)}
              className="h-7 gap-1 px-2 text-xs"
            >
              <Code2 className="size-3.5" />
              {codeOpen ? 'Hide Code' : 'Edit Code'}
            </Button>
          </div>
        </div>

        {/* Code Editor (collapsible) */}
        {codeOpen && (
          <div className="border-b border-border/60 bg-muted/20 p-3">
            <textarea
              value={localSource}
              onChange={(e) => updateSource(e.target.value)}
              placeholder="graph TD&#10;  A --> B"
              rows={4}
              className="w-full resize-y rounded-md border border-border bg-background font-mono text-xs p-2.5 text-foreground outline-none focus:ring-1 focus:ring-primary"
              spellCheck={false}
            />
          </div>
        )}

        {/* Render Preview */}
        <div className="p-4 min-h-[140px] flex items-center justify-center bg-background/50 overflow-x-auto">
          {renderError ? (
            <div className="flex flex-col items-center gap-1.5 text-destructive p-3 text-center">
              <AlertTriangle className="size-5" />
              <p className="text-xs font-medium">{renderError}</p>
            </div>
          ) : svgHtml ? (
            <div
              className="w-full flex justify-center [&>svg]:max-w-full [&>svg]:h-auto"
              dangerouslySetInnerHTML={{ __html: svgHtml }}
            />
          ) : (
            <div className="text-xs text-muted-foreground">Rendering diagram…</div>
          )}
        </div>

        {/* Caption */}
        <div className="border-t border-border/40 px-3.5 py-1.5 bg-muted/20">
          <input
            value={caption}
            onChange={(e) => updateCaption(e.target.value)}
            placeholder="Add a figure caption…"
            className="w-full bg-transparent text-xs text-muted-foreground placeholder:text-muted-foreground/50 outline-none"
          />
        </div>
      </div>
      {children}
    </PlateElement>
  );
}
