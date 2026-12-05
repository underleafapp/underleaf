import { motion, useReducedMotion } from 'motion/react';

import { cn } from '@/lib/utils';

export type ChipiPose = 'seed' | 'sprout' | 'idle' | 'wave' | 'happy';

/**
 * Chipi, the welcome flow's host. GUESS: Chipi is the leaf mascot the tour
 * calls Pip (same artwork), so this reuses that leaf and adds a growing-up
 * entrance: a seed, a stem that draws itself, the leaf unfurling, eyes opening.
 */
export function Chipi({ pose = 'idle', look = 0, className }: { pose?: ChipiPose; look?: number; className?: string }) {
  const still = useReducedMotion();
  const grown = pose !== 'seed' && pose !== 'sprout';
  const happy = pose === 'happy';
  const spring = { type: 'spring', stiffness: 120, damping: 14 } as const;
  return (
    <motion.svg
      viewBox="0 0 48 48"
      aria-hidden="true"
      className={cn('size-40 overflow-visible', className)}
      animate={still ? undefined : pose === 'wave' ? { rotate: [0, -7, 7, -4, 0] } : grown ? { y: [0, -3, 0] } : undefined}
      transition={pose === 'wave' ? { duration: 0.9, ease: 'easeOut' } : { duration: 3, repeat: Infinity, ease: 'easeInOut' }}
      style={{ transformOrigin: '24px 44px' }}
    >
      {/* Soil mound the seed sits in */}
      <ellipse cx="24" cy="45" rx="9" ry="2" fill="var(--foreground)" opacity="0.12" />
      <motion.circle
        cx="24" cy="43.5" r="2.4" fill="var(--brand)"
        initial={false}
        animate={{ scale: pose === 'seed' ? 1 : 0, opacity: pose === 'seed' ? 1 : 0 }}
        transition={{ duration: 0.4 }}
      />
      {/* Stem draws itself */}
      <motion.path
        d="M24 44 C24 40 23 37 21 34" stroke="var(--brand)" strokeWidth="2.4" strokeLinecap="round" fill="none"
        initial={false}
        animate={{ pathLength: pose === 'seed' ? 0 : 1 }}
        transition={{ duration: 0.9, ease: 'easeOut' }}
      />
      {/* Leaf unfurls from the stem tip */}
      <motion.g
        style={{ transformOrigin: '22px 34px' }}
        initial={false}
        animate={{ scale: grown ? 1 : 0, rotate: grown ? 0 : -40 }}
        transition={still ? { duration: 0 } : { ...spring, delay: grown ? 0.15 : 0 }}
      >
        <path d="M24 35 C10 33 5 21 9 8 C21 7 41 10 40 24 C39 32 32 36 24 35 Z" fill="var(--brand)" />
        <path d="M13 12 C20 18 26 24 30 32" stroke="var(--brand-foreground)" strokeOpacity="0.28" strokeWidth="1.6" strokeLinecap="round" fill="none" />
        <motion.g
          initial={false}
          animate={{ opacity: grown ? 1 : 0, x: (look - 1) * 0.9 }}
          transition={{ duration: 0.5, delay: grown ? 0.55 : 0 }}
        >
          {happy ? (
            <g stroke="var(--brand-foreground)" strokeWidth="1.9" strokeLinecap="round" fill="none">
              <path d="M16 20 q2 -2.6 4 0" /><path d="M26 20 q2 -2.6 4 0" />
            </g>
          ) : (
            <g fill="var(--brand-foreground)">
              {[18, 28].map((cx) => (
                <motion.ellipse
                  key={cx} cx={cx} cy="20" rx="1.9" ry="2.4" style={{ transformOrigin: `${cx}px 20px` }}
                  animate={still ? undefined : { scaleY: [1, 1, 0.1, 1] }}
                  transition={{ duration: 4, times: [0, 0.92, 0.96, 1], repeat: Infinity }}
                />
              ))}
            </g>
          )}
          <path
            d={happy ? 'M18.5 25 q4.5 5 9 0' : 'M19.5 25.5 q3.5 2.6 7 0'}
            stroke="var(--brand-foreground)" strokeWidth="1.9" strokeLinecap="round" fill={happy ? 'var(--brand-foreground)' : 'none'}
          />
          <circle cx="14.5" cy="24" r="1.8" fill="var(--brand-foreground)" opacity="0.22" />
          <circle cx="31.5" cy="24" r="1.8" fill="var(--brand-foreground)" opacity="0.22" />
        </motion.g>
      </motion.g>
    </motion.svg>
  );
}
