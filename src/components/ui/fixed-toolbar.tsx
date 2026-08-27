'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';
import { Toolbar } from './toolbar';

export function FixedToolbar(props: React.ComponentProps<typeof Toolbar>) {
  return (
    <Toolbar
      {...props}
      className={cn(
        'sticky top-0 left-0 z-20 w-full flex-wrap border-b border-border/70 bg-background px-3 py-1 motion-reduce:transition-none',
        props.className
      )}
    />
  );
}
