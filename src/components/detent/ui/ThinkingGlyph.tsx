import type { CSSProperties } from 'react';

const GLYPH = Array.from({ length: 25 }, (_, n) => {
  const x = n % 5;
  const y = Math.floor(n / 5);
  const corner = (x === 0 || x === 4) && (y === 0 || y === 4);
  return corner
    ? null
    : {
        d: ((x + y) * 0.1 - 1.4).toFixed(2),
        still: (0.16 + 0.5 * Math.max(0, 1 - Math.abs(x + y - 4) / 3)).toFixed(2),
      };
});

/** Detent 5x5 dot-matrix thinking glyph with a subtle diagonal wave. */
export function ThinkingGlyph({ className = '' }: { className?: string }) {
  return (
    <span className={`dt-dot-matrix ${className}`} aria-hidden="true">
      {GLYPH.map((g, i) =>
        g ? <i key={i} className="on" style={{ '--dt-d': `${g.d}s`, '--dt-still': g.still } as CSSProperties} /> : <i key={i} />,
      )}
    </span>
  );
}

/** Detent crisp circular progress spinner. */
export function Spinner({ size = 14, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden
      className={`motion-safe:animate-spin ${className}`}
      style={{ animationDuration: '0.75s' }}
    >
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1.75" />
      <path d="M14 8A6 6 0 0 0 8 2" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}
