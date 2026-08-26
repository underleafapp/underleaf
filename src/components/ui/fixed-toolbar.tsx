'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';
import { Toolbar } from './toolbar';

export function FixedToolbar(props: React.ComponentProps<typeof Toolbar>) {
  return (
    <Toolbar
      {...props}
      className={cn(
        'scrollbar-hide sticky top-0 left-0 z-20 w-full justify-between overflow-x-auto border-b border-border/70 bg-background/95 px-3 py-1 backdrop-blur-md supports-backdrop-blur:bg-background/80',
        props.className
      )}
    />
  );
}
