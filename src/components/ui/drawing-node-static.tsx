import type { SlateElementProps } from 'platejs/static';
import { SlateElement } from 'platejs/static';
import { drawingBoard, renderDrawingSvg } from '@underleaf/document-export/drawing';
import { cn } from '@/lib/utils';

export function DrawingElementStatic({
  children,
  className,
  element,
  ...props
}: SlateElementProps) {
  const strokes = element.strokes;
  const caption = typeof element.caption === 'string' ? element.caption : '';

  let svgHtml: string | null = null;
  try {
    const res = renderDrawingSvg(strokes, drawingBoard(element.boardHeight));
    svgHtml = res.svg;
  } catch {
    svgHtml = null;
  }

  return (
    <SlateElement className={cn('my-4', className)} element={element} {...props}>
      <figure className="ul-diagram m-0">
        <div className="ul-diagram-frame rounded-xl border border-border/80 bg-card p-4 overflow-x-auto shadow-xs">
          {svgHtml ? (
            <div
              className="w-full flex justify-center [&>svg]:max-w-full [&>svg]:h-auto"
              role="img"
              aria-label={caption || 'Drawing'}
              dangerouslySetInnerHTML={{ __html: svgHtml }}
            />
          ) : (
            <div className="text-center text-xs text-muted-foreground italic">Drawing</div>
          )}
        </div>
        {caption && (
          <figcaption className="mt-2 text-center text-xs text-muted-foreground italic">{caption}</figcaption>
        )}
      </figure>
      {children}
    </SlateElement>
  );
}
