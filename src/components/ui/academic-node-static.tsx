import type { SlateElementProps } from 'platejs/static';
import { SlateElement } from 'platejs/static';
import { cn } from '@/lib/utils';

export function ProblemElementStatic({
  children,
  className,
  element,
  ...props
}: SlateElementProps) {
  const numberStr = typeof element.number === 'string' ? element.number : '';

  return (
    <SlateElement
      className={cn(
        'my-4 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 pl-4 border-l-4 border-l-amber-500 shadow-xs',
        className
      )}
      element={element}
      {...props}
    >
      <div className="mb-2 text-xs font-bold text-amber-700">
        {numberStr ? `Problem ${numberStr}` : 'Problem'}
      </div>
      <div className="space-y-2">{children}</div>
    </SlateElement>
  );
}

export function ProblemQuestionElementStatic({
  children,
  className,
  ...props
}: SlateElementProps) {
  return (
    <SlateElement className={cn('text-sm text-foreground', className)} {...props}>
      {children}
    </SlateElement>
  );
}

export function ProblemSolutionElementStatic({
  children,
  className,
  ...props
}: SlateElementProps) {
  return (
    <SlateElement className={cn('mt-3 border-t border-amber-500/20 pt-2 text-sm', className)} {...props}>
      <div className="text-xs font-semibold text-amber-800 mb-1">Solution:</div>
      {children}
    </SlateElement>
  );
}

export function DefinitionElementStatic({
  children,
  className,
  element,
  ...props
}: SlateElementProps) {
  const title = typeof element.title === 'string' ? element.title : 'Definition';

  return (
    <SlateElement
      className={cn(
        'my-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 pl-4 border-l-4 border-l-emerald-500 shadow-xs',
        className
      )}
      element={element}
      {...props}
    >
      <div className="mb-2 text-xs font-bold text-emerald-700">{title}</div>
      <div className="space-y-2">{children}</div>
    </SlateElement>
  );
}
