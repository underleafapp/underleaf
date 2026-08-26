import type { SlateElementProps } from 'platejs/static';
import { SlateElement } from 'platejs/static';
import { cn } from '@/lib/utils';

export function ChartElementStatic({
  children,
  className,
  element,
  ...props
}: SlateElementProps) {
  const title = typeof element.title === 'string' ? element.title : '';
  const labels: string[] = Array.isArray(element.labels) ? element.labels : [];
  const datasets = Array.isArray(element.datasets) ? element.datasets : [];
  const caption = typeof element.caption === 'string' ? element.caption : '';

  return (
    <SlateElement className={cn('my-4', className)} element={element} {...props}>
      <div className="rounded-xl border border-border/80 bg-card p-4 shadow-xs">
        {title && <p className="mb-2 text-sm font-semibold text-foreground">{title}</p>}
        <div className="text-xs text-muted-foreground">
          Labels: {labels.join(', ')} | Series: {datasets.map((d: any) => d.label).join(', ')}
        </div>
        {caption && (
          <p className="mt-2 text-center text-xs text-muted-foreground italic">{caption}</p>
        )}
      </div>
      {children}
    </SlateElement>
  );
}
