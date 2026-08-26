'use client';

import * as React from 'react';
import { PlateElement } from 'platejs/react';
import { HelpCircle, BookOpen } from 'lucide-react';
import { cn } from '@/lib/utils';

export function ProblemElement({
  attributes,
  children,
  className,
  editor,
  element,
  ...props
}: React.ComponentProps<typeof PlateElement>) {
  const numberStr = typeof element.number === 'string' ? element.number : '';

  return (
    <PlateElement
      className={cn(
        'my-4 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 pl-4 border-l-4 border-l-amber-500 shadow-xs',
        className
      )}
      editor={editor}
      element={element}
      attributes={{
        ...attributes,
        'data-plate-open-context-menu': true,
      }}
      {...props}
    >
      <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-amber-400 select-none">
        <HelpCircle className="size-3.5" />
        <span>{numberStr ? `Problem ${numberStr}` : 'Problem'}</span>
      </div>
      <div className="space-y-2">{children}</div>
    </PlateElement>
  );
}

export function ProblemQuestionElement({
  attributes,
  children,
  className,
  ...props
}: React.ComponentProps<typeof PlateElement>) {
  return (
    <PlateElement className={cn('text-sm text-foreground', className)} attributes={attributes} {...props}>
      {children}
    </PlateElement>
  );
}

export function ProblemSolutionElement({
  attributes,
  children,
  className,
  ...props
}: React.ComponentProps<typeof PlateElement>) {
  return (
    <PlateElement
      className={cn('mt-3 border-t border-amber-500/20 pt-2 text-sm text-foreground/90', className)}
      attributes={attributes}
      {...props}
    >
      <span className="text-xs font-semibold text-amber-800/80 dark:text-amber-300 select-none block mb-1">
        Solution:
      </span>
      {children}
    </PlateElement>
  );
}

export function DefinitionElement({
  attributes,
  children,
  className,
  editor,
  element,
  ...props
}: React.ComponentProps<typeof PlateElement>) {
  const title = typeof element.title === 'string' ? element.title : 'Definition';

  return (
    <PlateElement
      className={cn(
        'my-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 pl-4 border-l-4 border-l-emerald-500 shadow-xs',
        className
      )}
      editor={editor}
      element={element}
      attributes={{
        ...attributes,
        'data-plate-open-context-menu': true,
      }}
      {...props}
    >
      <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400 select-none">
        <BookOpen className="size-3.5" />
        <span>{title}</span>
      </div>
      <div className="space-y-2">{children}</div>
    </PlateElement>
  );
}
