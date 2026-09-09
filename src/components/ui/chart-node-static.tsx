import type { SlateElementProps } from 'platejs/static';
import { SlateElement } from 'platejs/static';
import { cn } from '@/lib/utils';
import { ChartPreview, readChartData } from './chart-preview';

export function ChartElementStatic({
  children,
  className,
  element,
  ...props
}: SlateElementProps) {
  const title = typeof element.title === 'string' ? element.title : '';
  const { labels, datasets } = readChartData(element);
  const caption = typeof element.caption === 'string' ? element.caption : '';

  return (
    <SlateElement className={cn('my-4', className)} element={element} {...props}>
      <div className="rounded-xl border border-border/80 bg-card p-4 shadow-xs">
        {title && <p className="mb-2 text-sm font-semibold text-foreground">{title}</p>}
        <ChartPreview labels={labels} datasets={datasets} />
        {caption && (
          <p className="mt-2 text-center text-xs text-muted-foreground italic">{caption}</p>
        )}
      </div>
      {children}
    </SlateElement>
  );
}
