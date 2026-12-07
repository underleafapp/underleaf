import type { CSSProperties } from 'react';

import { cn } from '@/lib/utils';

/**
 * The line that shows where a dragged thing will land. One look for every
 * drag in the editor: the outline's reorder and a block dragged in from the
 * Insert tab. Position it with `style` (absolute in a list, fixed over the page).
 */
export function DropIndicator({ style, className }: { style: CSSProperties; className?: string }) {
  return (
    <span
      aria-hidden
      style={style}
      className={cn('pointer-events-none h-0.5 animate-in rounded-full bg-brand fade-in-0 duration-100 motion-reduce:animate-none', className)}
    />
  );
}

/** The label that follows the pointer during a drag. */
export function DragGhost({ x, y, label }: { x: number; y: number; label: string }) {
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed z-50 max-w-52 truncate rounded-full border border-line bg-background px-3 py-1 text-foreground text-ui"
      style={{ left: x + 12, top: y - 14 }}
    >
      {label}
    </div>
  );
}
