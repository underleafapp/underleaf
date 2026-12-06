import { cn } from '@/lib/utils';

/** Blur grows toward the edge in steps, each layer masked to a shorter band, under a fade to the desk color. */
const LAYERS = [
  { blur: 1, mask: 'linear-gradient(to bottom, black 0%, black 30%, transparent 100%)' },
  { blur: 3, mask: 'linear-gradient(to bottom, black 0%, black 15%, transparent 65%)' },
  { blur: 8, mask: 'linear-gradient(to bottom, black 0%, transparent 35%)' },
] as const;

/**
 * Content scrolling up under the header softens and fades into the desk
 * instead of being cut off at a hard line. Place at the top of a positioned
 * scroll area.
 */
export function ProgressiveFade({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('pointer-events-none absolute inset-x-0 top-0 z-20 h-10 print:hidden', className)}>
      {LAYERS.map(({ blur, mask }) => (
        <div
          key={blur}
          className="absolute inset-0"
          style={{ backdropFilter: `blur(${blur}px)`, WebkitBackdropFilter: `blur(${blur}px)`, maskImage: mask, WebkitMaskImage: mask }}
        />
      ))}
      <div data-desk-fade className="absolute inset-0 bg-linear-to-b from-desk via-desk/60 to-transparent" />
    </div>
  );
}
