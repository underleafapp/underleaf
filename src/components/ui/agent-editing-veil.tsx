import * as React from 'react';

import { cn } from '@/lib/utils';

/** How long the veil stays mounted after it goes quiet, so it can fade out. */
const FADE_MS = 220;

/**
 * A calm veil over a block the Agent is writing: a soft pulse and a short label, no shadows or
 * gradients. It fades in and out, and is not in the page at all while the Agent is idle, so its
 * label never shows up in the block's text. It never takes clicks.
 */
export function AgentEditingVeil({ active, className }: { active: boolean; className?: string }) {
  const [mounted, setMounted] = React.useState(active);
  const [visible, setVisible] = React.useState(false);

  React.useEffect(() => {
    if (active) {
      setMounted(true);
      const frame = window.requestAnimationFrame(() => setVisible(true));
      return () => window.cancelAnimationFrame(frame);
    }
    setVisible(false);
    const timer = window.setTimeout(() => setMounted(false), FADE_MS);
    return () => window.clearTimeout(timer);
  }, [active]);

  if (!mounted) return null;
  return (
    <div
      aria-hidden
      data-underleaf-ui
      className={cn(
        'pointer-events-none absolute inset-0 z-20 flex items-start justify-end rounded-md bg-background/85 p-2 transition-opacity duration-200 select-none',
        visible ? 'opacity-100' : 'opacity-0',
        className,
      )}
    >
      <span className="agent-editing-pulse rounded-full bg-fill-selected px-2 py-0.5 text-ui text-muted-foreground">Updating…</span>
    </div>
  );
}
