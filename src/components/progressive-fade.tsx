import { cn } from '@/lib/utils';

/** The header's height (`h-13`), which the canvas runs under so the page fades beneath it. */
export const HEADER_PX = 52;
const TOP_FADE_PX = HEADER_PX + 40;
const SIDE_FADE_PX = 48;

type Edge = 'top' | 'bottom' | 'left' | 'right';

/** Blur grows toward the edge in steps, each layer masked to a shorter band, under a fade to the desk color. */
const LAYERS = [
  { blur: 1, hold: 30, end: 100 },
  { blur: 3, hold: 15, end: 65 },
  { blur: 8, hold: 0, end: 35 },
] as const;

const DIRECTION: Record<Edge, string> = { top: 'to bottom', bottom: 'to top', left: 'to right', right: 'to left' };

function maskFor(edge: Edge, hold: number, end: number): string {
  return `linear-gradient(${DIRECTION[edge]}, black 0%, black ${hold}%, transparent ${end}%)`;
}

/**
 * Content scrolling under an edge (the header, the outline, the side panel)
 * softens and fades into the desk instead of being cut off at a hard line.
 * Place inside a positioned scroll area. The top fade is tall enough to sit
 * behind the header, which has no fill of its own.
 */
export function ProgressiveFade({ edge = 'top', size, solid: solidSize, className }: { edge?: Edge; size?: number; /** Length of the fully opaque stretch at the edge. */ solid?: number; className?: string }) {
  const extent = size ?? (edge === 'top' ? TOP_FADE_PX : SIDE_FADE_PX);
  const solid = solidSize ?? (edge === 'top' ? HEADER_PX : Math.round(extent * 0.35));
  return (
    <div
      aria-hidden
      className={cn(
        'pointer-events-none absolute z-20 print:hidden',
        edge === 'top' && 'inset-x-0 top-0',
        edge === 'bottom' && 'inset-x-0 bottom-0',
        edge === 'left' && 'inset-y-0 left-0 z-10',
        edge === 'right' && 'inset-y-0 right-0 z-10',
        className,
      )}
      style={edge === 'top' || edge === 'bottom' ? { height: extent } : { width: extent }}
    >
      {LAYERS.map((layer) => {
        const mask = maskFor(edge, layer.hold, layer.end);
        return (
          <div
            key={layer.blur}
            className="absolute inset-0"
            style={{ backdropFilter: `blur(${layer.blur}px)`, WebkitBackdropFilter: `blur(${layer.blur}px)`, maskImage: mask, WebkitMaskImage: mask }}
          />
        );
      })}
      <div
        data-desk-fade
        className="desk-fade absolute inset-0"
        style={{ '--desk-fade-image': `linear-gradient(${DIRECTION[edge]}, var(--color-desk) ${solid}px, transparent 100%)` } as React.CSSProperties}
      />
    </div>
  );
}
