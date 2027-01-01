import * as React from 'react';

import type { PlateContentProps } from 'platejs/react';

import { PlateContainer, PlateContent } from 'platejs/react';

import { cn } from '@/lib/utils';

export function EditorContainer({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <PlateContainer
      className={cn(
        'ignore-click-outside/toolbar',
        'relative w-full cursor-text select-text overflow-visible caret-primary selection:bg-foreground/18 focus-visible:outline-none [&_.slate-selection-area]:z-50 [&_.slate-selection-area]:border [&_.slate-selection-area]:border-line-strong [&_.slate-selection-area]:bg-fill-selected',
        className
      )}
      {...props}
    />
  );
}

/** The page view's text: size, type and padding come from the sheet stylesheet (features/page-view). */
export function Editor({
  className,
  disabled,
  ref,
  ...props
}: PlateContentProps & { ref?: React.RefObject<HTMLDivElement | null> }) {
  return (
    <PlateContent
      ref={ref}
      className={cn(
        'group/editor',
        'relative w-full cursor-text select-text whitespace-break-spaces break-words',
        'rounded-none ring-offset-background focus-visible:outline-none',
        '**:data-slate-placeholder:!top-1/2 **:data-slate-placeholder:-translate-y-1/2 placeholder:text-muted-foreground/80 **:data-slate-placeholder:text-muted-foreground/80 **:data-slate-placeholder:opacity-100! **:data-slate-placeholder:font-sans!',
        '[&_strong]:font-bold',
        disabled && 'cursor-not-allowed opacity-50',
        className
      )}
      disabled={disabled}
      disableDefaultStyles
      {...props}
    />
  );
}
