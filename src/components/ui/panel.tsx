import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function PanelHeader({ title, children, className }: { title: string; children?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-w-0 shrink-0 items-center gap-3 px-4 py-3', className)}>
      <h2 className="min-w-fit flex-1 truncate text-sm font-semibold">{title}</h2>
      {children}
    </div>
  );
}

export function SidebarItem({ className, ...props }: ComponentProps<'button'>) {
  return (
    <button type="button" className={cn(
      'ui-focus flex min-h-8 w-full cursor-default items-center gap-2 rounded-md px-2.5 text-left text-ui font-medium transition-colors hover:bg-fill-hover aria-[current=page]:bg-fill-pressed disabled:opacity-40',
      className,
    )} {...props} />
  );
}

export function EmptyState({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-12 text-center text-ui">
      {icon}
      <p className="mt-3 text-sm font-medium">{title}</p>
      {children}
    </div>
  );
}
