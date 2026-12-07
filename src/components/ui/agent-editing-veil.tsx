import { cn } from '@/lib/utils';

/**
 * A calm veil over a block the Agent is writing: a soft pulse and a short label, no shadows or
 * gradients. Always mounted so it fades in and out; it never takes clicks.
 */
export function AgentEditingVeil({ active, className }: { active: boolean; className?: string }) {
  return (
    <div
      aria-hidden={!active}
      data-underleaf-ui
      className={cn(
        'pointer-events-none absolute inset-0 z-20 flex items-start justify-end rounded-md bg-background/85 p-2 transition-opacity duration-200',
        active ? 'opacity-100' : 'opacity-0',
        className,
      )}
    >
      <span className={cn('rounded-full bg-fill-selected px-2 py-0.5 text-ui text-muted-foreground', active && 'agent-editing-pulse')}>
        Updating…
      </span>
    </div>
  );
}
