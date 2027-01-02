import type { SlateElementProps } from 'platejs/static';
import { SlateElement } from 'platejs/static';
import { resolveTheme } from '@underleaf/document-core/theme';
import { mermaidLookOf, renderMermaidSvg } from '@underleaf/document-export/mermaid-svg';
import { useViewPublishing } from '@/features/page-view/view-publishing';
import { isNarrowDiagram } from './mermaid-size';
import { staticFigureStyle } from './static-figure-style';
import { cn } from '@/lib/utils';

export function MermaidElementStatic({
  children,
  className,
  element,
  ...props
}: SlateElementProps) {
  const publishing = useViewPublishing();
  const source = typeof element.source === 'string' ? element.source : '';
  const caption = typeof element.caption === 'string' ? element.caption : '';
  const theme = typeof element.theme === 'string' ? element.theme : 'default';

  let svgHtml: string | null = null;
  if (source.trim()) {
    try {
      const look = mermaidLookOf(resolveTheme(publishing));
      svgHtml = renderMermaidSvg(source, {
        theme,
        look,
        narrow: isNarrowDiagram(element.width),
      }).svg;
    } catch {
      svgHtml = null;
    }
  }

  return (
    <SlateElement className={cn('my-4', className)} element={element} {...props}>
      <figure className="ul-diagram m-0" style={staticFigureStyle(element)}>
        {svgHtml ? (
          <div
            className="ul-diagram-frame rounded-xl border border-border/80 bg-card p-4 overflow-x-auto shadow-xs"
            role="img"
            aria-label={caption || 'Diagram'}
            dangerouslySetInnerHTML={{ __html: svgHtml }}
          />
        ) : (
          <div className="ul-code-wrap rounded-xl border border-border/80 bg-card p-4 overflow-x-auto shadow-xs">
            <pre className="font-mono text-xs text-foreground whitespace-pre-wrap">{source}</pre>
          </div>
        )}
        {caption && (
          <figcaption className="mt-2 text-center text-xs text-muted-foreground italic">{caption}</figcaption>
        )}
      </figure>
      {children}
    </SlateElement>
  );
}
