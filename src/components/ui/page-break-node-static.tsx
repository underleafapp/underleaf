import type { SlateElementProps } from 'platejs/static';
import { SlateElement } from 'platejs/static';
import { cn } from '@/lib/utils';

export function PageBreakElementStatic({
  children,
  className,
  ...props
}: SlateElementProps) {
  return (
    <SlateElement className={cn('my-6 select-none', className)} {...props}>
      <div className="relative flex items-center justify-center">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-dashed border-muted-foreground/30" />
        </div>
        <div className="relative rounded-full border border-border/80 bg-background px-3 py-1 text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
          Page Break
        </div>
      </div>
      {children}
    </SlateElement>
  );
}
