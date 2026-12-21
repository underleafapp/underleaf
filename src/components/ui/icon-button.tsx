import type { ComponentProps } from 'react';
import { Button } from './button';
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip';
import { cn } from '@/lib/utils';

type IconButtonProps = Omit<ComponentProps<typeof Button>, 'size' | 'title'> & {
  'aria-label': string;
  size?: 'xs' | 'sm' | 'default' | 'lg';
  tooltip?: string;
};

/** Keep the accessible name independent of optional shortcut hints. */
export function IconButton({ size = 'sm', tooltip, variant = 'ghost', className, ...props }: IconButtonProps) {
  const button = (
    <Button type="button" variant={variant} size={size === 'default' ? 'icon' : `icon-${size}`}
      className={cn(variant === 'ghost' && 'text-muted-foreground hover:text-foreground aria-pressed:text-foreground', className)}
      {...props} />
  );
  return tooltip ? (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  ) : button;
}
