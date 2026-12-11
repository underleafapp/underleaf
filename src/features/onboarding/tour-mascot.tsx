import { motion, useReducedMotion } from 'motion/react';

import { cn } from '@/lib/utils';

export type MascotMood = 'idle' | 'happy' | 'wave';

/**
 * Pip, the tour's guide: a leaf with a face. It bobs while it waits, waves
 * hello, and hops with closed happy eyes when a quest is done.
 */
export function TourMascot({ mood = 'idle', className }: { mood?: MascotMood; className?: string }) {
  const still = useReducedMotion();
  const happy = mood === 'happy';
  return (
    <motion.svg
      viewBox="0 0 48 48"
      aria-hidden="true"
      className={cn('size-11 shrink-0 overflow-visible', className)}
      animate={still ? undefined : happy
        ? { y: [0, -9, 0, -4, 0], rotate: [0, -8, 8, 0] }
        : mood === 'wave' ? { rotate: [0, -10, 10, -6, 0] } : { y: [0, -2.5, 0] }}
      transition={happy || mood === 'wave'
        ? { duration: 0.7, ease: 'easeOut' }
        : { duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
    >
      {/* Stem */}
      <path d="M24 44 C24 40 23 37 21 34" stroke="var(--brand)" strokeWidth="2.4" strokeLinecap="round" fill="none" />
      {/* Leaf */}
      <path d="M24 35 C10 33 5 21 9 8 C21 7 41 10 40 24 C39 32 32 36 24 35 Z" fill="var(--brand)" />
      <path d="M13 12 C20 18 26 24 30 32" stroke="var(--brand-foreground)" strokeOpacity="0.28" strokeWidth="1.6" strokeLinecap="round" fill="none" />
      {/* Face */}
      {happy ? (
        <g stroke="var(--brand-foreground)" strokeWidth="1.9" strokeLinecap="round" fill="none">
          <path d="M16 20 q2 -2.6 4 0" />
          <path d="M26 20 q2 -2.6 4 0" />
        </g>
      ) : (
        <g fill="var(--brand-foreground)">
          <motion.ellipse
            cx="18" cy="20" rx="1.9" ry="2.4"
            animate={still ? undefined : { scaleY: [1, 1, 0.1, 1] }}
            transition={{ duration: 4, times: [0, 0.92, 0.96, 1], repeat: Infinity }}
            style={{ transformOrigin: '18px 20px' }}
          />
          <motion.ellipse
            cx="28" cy="20" rx="1.9" ry="2.4"
            animate={still ? undefined : { scaleY: [1, 1, 0.1, 1] }}
            transition={{ duration: 4, times: [0, 0.92, 0.96, 1], repeat: Infinity }}
            style={{ transformOrigin: '28px 20px' }}
          />
        </g>
      )}
      <path
        d={happy ? 'M18.5 25 q4.5 5 9 0' : 'M19.5 25.5 q3.5 2.6 7 0'}
        stroke="var(--brand-foreground)" strokeWidth="1.9" strokeLinecap="round" fill={happy ? 'var(--brand-foreground)' : 'none'} fillOpacity={happy ? 0.9 : 0}
      />
      {/* Cheeks */}
      <circle cx="14.5" cy="24" r="1.8" fill="var(--brand-foreground)" opacity="0.22" />
      <circle cx="31.5" cy="24" r="1.8" fill="var(--brand-foreground)" opacity="0.22" />
    </motion.svg>
  );
}
