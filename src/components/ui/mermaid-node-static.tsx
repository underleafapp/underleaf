import type { SlateElementProps } from 'platejs/static';
import { SlateElement } from 'platejs/static';
import { cn } from '@/lib/utils';

export function MermaidElementStatic({
  children,
  className,
  element,
  ...props
}: SlateElementProps) {
  const source = typeof element.source === 'string' ? element.source : '';
  const caption = typeof element.caption === 'string' ? element.caption : '';

  return (
    <SlateElement className={cn('my-4', className)} element={element} {...props}>
      <div className="rounded-xl border border-border/80 bg-card p-4 overflow-x-auto shadow-xs">
        <pre className="font-mono text-xs text-foreground whitespace-pre-wrap">{source}</pre>
        {caption && (
          <p className="mt-2 text-center text-xs text-muted-foreground italic">{caption}</p>
        )}
      </div>
      {children}
    </SlateElement>
  );
}
