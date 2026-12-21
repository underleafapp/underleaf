import type { ComponentProps } from 'react';
import { MagnifyingGlassIcon } from '@underleaf/document-export/product-icons';
import { cn } from '@/lib/utils';
import { Input } from './input';

export function SearchField({ className, ...props }: ComponentProps<'input'> & { 'aria-label': string }) {
  return (
    <label className={cn('relative block min-w-0', className)}>
      <MagnifyingGlassIcon className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input type="search" placeholder="Search" className="h-7 select-text pl-8 pr-2" {...props} />
    </label>
  );
}
