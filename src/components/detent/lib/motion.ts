/** Detent motion curves and spring presets (https://detentui.com). */
export const ease = {
  out: [0.2, 0.9, 0.25, 1] as const,
};

export const spring = {
  snappy: { type: 'spring', stiffness: 560, damping: 42, mass: 0.6 } as const,
  smooth: { type: 'spring', bounce: 0, duration: 0.36 } as const,
};

export const press = { scale: 0.97 };
