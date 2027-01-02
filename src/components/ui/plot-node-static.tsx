import type { SlateElementProps } from 'platejs/static';
import { SlateElement } from 'platejs/static';
import { cn } from '@/lib/utils';
import { PlotPreview } from './plot-preview';
import { staticFigureStyle } from './static-figure-style';

export function PlotElementStatic({
  children,
  className,
  element,
  ...props
}: SlateElementProps) {
  const caption = typeof element.caption === 'string' ? element.caption : '';

  return (
    <SlateElement className={cn('my-4', className)} element={element} {...props}>
      <figure className="ul-chart m-0" style={staticFigureStyle(element)}>
        <div className="ul-chart-frame rounded-xl border border-border/80 bg-card p-4 shadow-xs">
          <PlotPreview element={element} />
        </div>
        {caption && (
          <figcaption className="mt-2 text-center text-xs text-muted-foreground italic">{caption}</figcaption>
        )}
      </figure>
      {children}
    </SlateElement>
  );
}
