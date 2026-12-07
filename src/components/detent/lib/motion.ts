/** Detent motion curves and spring presets (https://detentui.com). */
export const ease = {
  out: [0.2, 0.9, 0.25, 1] as const,
  inOut: [0.6, 0, 0.3, 1] as const,
};

export const dur = {
  exit: 0.12,
  hover: 0.15,
  enter: 0.2,
  swap: 0.24,
  panel: 0.34,
};

export const spring = {
  snappy: { type: 'spring', stiffness: 560, damping: 42, mass: 0.6 } as const,
  smooth: { type: 'spring', bounce: 0, duration: 0.36 } as const,
  soft: { type: 'spring', bounce: 0.12, duration: 0.5 } as const,
  release: { type: 'spring', stiffness: 320, damping: 32 } as const,
  move: { type: 'spring', stiffness: 420, damping: 38 } as const,
  pop: { type: 'spring', bounce: 0.3, duration: 0.4 } as const,
};

export const press = { scale: 0.97 };
