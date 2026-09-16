'use client';

import * as React from 'react';

import { cn } from '@/lib/utils';

import { Toolbar } from './toolbar';

export function FixedToolbar({
  className,
  ...props
}: React.ComponentProps<typeof Toolbar>) {
  return (
    <div className="sticky top-0 z-40 -mx-1 mb-2 border-b border-border/60 bg-background/95 px-1 py-1 backdrop-blur supports-[backdrop-filter]:bg-background/80 print:hidden">
      <Toolbar
        {...props}
        className={cn(
          'max-w-full gap-1 overflow-x-auto scrollbar-none',
          className,
        )}
      />
    </div>
  );
}
