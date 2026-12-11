/**
 * Chipi, Underleaf's assistant: one character everywhere (the welcome flow,
 * the tour, the Agent panel, a running turn). Everything that decides how it
 * looks and moves is a plain number here, as a fraction of its size, so the
 * native app (GPUI) can draw the same Chipi from the same table. See
 * `docs/chipi.md`.
 */

export type ChipiMood =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'happy'
  | 'sleepy'
  | 'wave'
  | 'curious'
  | 'surprised';

export type ChipiTone = 'ink' | 'paper' | 'brand';

/** Fills, as CSS custom properties of the app theme. */
export const CHIPI_TONES: Readonly<Record<ChipiTone, { face: string; eye: string }>> = {
  ink: { face: 'var(--foreground)', eye: 'var(--background)' },
  paper: { face: 'var(--background)', eye: 'var(--foreground)' },
  brand: { face: 'var(--brand)', eye: 'var(--brand-foreground)' },
};

/** Shape, in fractions of the body's side. */
export const CHIPI_SHAPE = {
  /** Corner radius of the rounded square body. */
  radius: 0.32,
  /** Eye width (never under 2 px). */
  eye: 0.13,
  /** Open eye height, as a multiple of the eye width. */
  eyeHeight: 1.75,
  /** Space between the eyes. */
  eyeGap: 0.14,
  /** How far the eyes travel from the middle when looking around. */
  reach: 0.085,
  /** Cheeks (shown when happy, at 32 px and up): offset from the centre, size, opacity. */
  cheekX: 0.27,
  cheekY: 0.14,
  cheekWidth: 0.12,
  cheekHeight: 0.07,
  cheekOpacity: 0.5,
  /** Sizes from which Chipi breathes, shows cheeks and gets a soft top light. */
  detailFrom: 32,
} as const;

/**
 * Where each mood points the eyes (in units of `reach`), how open the lids are
 * (1 open, 0 shut), and the eye shape. `follow` moods track the pointer or
 * the thing Chipi is told to look at.
 */
export const CHIPI_MOODS: Readonly<Record<ChipiMood, {
  eyes: 'open' | 'arc' | 'round';
  lid: number;
  look: { x: number; y: number } | 'follow' | 'scan';
  /** Head tilt in degrees. */
  tilt: number;
}>> = {
  idle: { eyes: 'open', lid: 1, look: 'follow', tilt: 0 },
  listening: { eyes: 'open', lid: 1, look: { x: 0.45, y: 0.75 }, tilt: 0 },
  thinking: { eyes: 'open', lid: 1, look: 'scan', tilt: 0 },
  happy: { eyes: 'arc', lid: 1, look: { x: 0, y: -0.3 }, tilt: 0 },
  sleepy: { eyes: 'open', lid: 0.32, look: { x: 0, y: 0.6 }, tilt: 0 },
  wave: { eyes: 'arc', lid: 1, look: { x: 0, y: -0.3 }, tilt: 0 },
  curious: { eyes: 'open', lid: 1, look: 'follow', tilt: 8 },
  surprised: { eyes: 'round', lid: 1, look: { x: 0, y: -0.2 }, tilt: 0 },
};

/** Timings, in seconds unless named otherwise. */
export const CHIPI_MOTION = {
  /** Eye spring. */
  eyeStiffness: 220,
  eyeDamping: 22,
  /** Pointer distance (px) at which the eyes reach their full travel. */
  followRange: 240,
  /** A blink every 3.2 to 7 seconds, 0.18 s long, down to 10 % open. */
  blinkEvery: [3.2, 7] as const,
  blinkLength: 0.18,
  /** Breathing: the body grows this much taller and back, once per period. */
  breath: 0.025,
  breathPeriod: 3.2,
  /** Thinking: the eyes sweep side to side, one way in this long. */
  scanLength: 0.7,
  /** Happy hop: height (fraction of size), squash on landing, length. */
  hopHeight: 0.18,
  hopSquash: 0.12,
  hopLength: 0.55,
  /** Wave: the body rocks through these angles. */
  waveAngles: [0, -10, 10, -6, 0] as const,
  waveLength: 0.8,
  /** Surprised: eyes grow by this much. */
  surpriseScale: 1.35,
  /** Drop-in entrance: starts this many sizes above, lands with a squash. */
  dropFrom: 1.6,
  dropLength: 0.5,
} as const;
