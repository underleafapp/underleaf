import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** The color itself stays exact. A small rim keeps pale colors visible on paper. */
export const swatchStyle = 'ui-swatch grid size-4 shrink-0 cursor-default place-items-center rounded-full outline-offset-2 transition-transform duration-150 hover:scale-110 focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none';

export function Swatch({ color, className, ...props }: ComponentProps<'button'> & { color: string; 'aria-label': string }) {
  return (
    <button type="button" role="radio" style={{ backgroundColor: color }}
      className={cn(swatchStyle, 'aria-checked:outline-1 aria-checked:outline-solid aria-checked:outline-foreground aria-checked:hover:scale-100', className)}
      {...props} />
  );
}
