import { motion, useReducedMotion } from 'motion/react';

const ROLL = { type: 'spring', stiffness: 380, damping: 34, mass: 0.8 } as const;

/** Detent mechanical rolling-digit counter for timers and live counts. */
export function RollingText({ text, className = '' }: { text: string; className?: string }) {
  const still = !!useReducedMotion();
  const chars = [...text];
  return (
    <span className={`dt-tnum relative inline-flex ${className}`} style={{ lineHeight: '1.25em', height: '1.25em' }}>
      <span className="sr-only">{text}</span>
      {chars.map((c, i) => {
        const key = chars.length - i;
        return /\d/.test(c) ? (
          <Digit key={key} d={Number(c)} still={still} />
        ) : (
          <span key={`${key}${c}`} aria-hidden className="whitespace-pre">
            {c}
          </span>
        );
      })}
    </span>
  );
}

function Digit({ d, still }: { d: number; still: boolean }) {
  return (
    <span aria-hidden className="relative inline-block overflow-hidden" style={{ height: '1.25em', width: '1ch' }}>
      <motion.span
        className="absolute inset-x-0 top-0 flex flex-col items-center"
        initial={false}
        animate={{ y: `${-d * 10}%` }}
        transition={still ? { duration: 0 } : ROLL}
      >
        {Array.from({ length: 10 }, (_, n) => (
          <span key={n} className="block" style={{ height: '1.25em' }}>
            {n}
          </span>
        ))}
      </motion.span>
    </span>
  );
}
