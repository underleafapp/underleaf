import { useEffect, useRef, type CSSProperties } from 'react';
import { animate, motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react';

import { CHIPI_MOODS, CHIPI_MOTION, CHIPI_SHAPE, CHIPI_TONES, type ChipiMood, type ChipiTone } from './chipi-spec';

export type { ChipiMood, ChipiTone } from './chipi-spec';

/**
 * Chipi, the assistant's face: a rounded square with two eyes. The same
 * character greets the person in the welcome flow, coaches the tour, and waits
 * in the Agent panel. Its eyes follow the pointer (or `lookAt`), look down
 * while the person types, scan while thinking; it hops when happy, rocks when
 * it waves, and blinks now and then. Shape and timings: `chipi-spec.ts`.
 */
export function Chipi({
  size = 40,
  mood = 'idle',
  tone = 'ink',
  lookAt,
  entrance,
  label,
  className,
  ground = false,
}: {
  size?: number;
  mood?: ChipiMood;
  tone?: ChipiTone;
  /** A CSS selector Chipi keeps its eyes on (in follow moods), instead of the pointer. */
  lookAt?: string | null;
  /** How Chipi arrives: dropping in from above, or popping up in place. */
  entrance?: 'drop' | 'pop';
  label?: string;
  className?: string;
  /** A soft shadow on the ground under Chipi, which shrinks as it hops (for the bigger stages). */
  ground?: boolean;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion() ?? false;
  const spec = CHIPI_MOODS[mood];
  const detailed = size >= CHIPI_SHAPE.detailFrom;
  const reach = size * CHIPI_SHAPE.reach;
  const eye = Math.max(2, size * CHIPI_SHAPE.eye);

  // Eyes: where they point, and how open they are.
  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const x = useSpring(rx, { stiffness: CHIPI_MOTION.eyeStiffness, damping: CHIPI_MOTION.eyeDamping });
  const y = useSpring(ry, { stiffness: CHIPI_MOTION.eyeStiffness, damping: CHIPI_MOTION.eyeDamping });
  const lid = useMotionValue(1);
  const grow = useMotionValue(1);
  const height = useTransform([lid, grow], ([l, g]) => eye * CHIPI_SHAPE.eyeHeight * (l as number) * (g as number));
  const width = useTransform(grow, (g) => eye * (spec.eyes === 'round' ? 1.45 : 1) * g);

  // Body: hop, squash and stretch, tilt.
  const bodyY = useMotionValue(entrance === 'drop' && !reduce ? -size * CHIPI_MOTION.dropFrom : 0);
  const scaleX = useMotionValue(entrance === 'pop' && !reduce ? 0.6 : 1);
  const scaleY = useMotionValue(entrance === 'pop' && !reduce ? 0.6 : 1);
  const rotate = useMotionValue(0);
  const opacity = useMotionValue(entrance && !reduce ? 0 : 1);

  // Arrival.
  useEffect(() => {
    if (!entrance || reduce) return;
    const runs = [animate(opacity, 1, { duration: 0.18 })];
    if (entrance === 'drop') {
      runs.push(animate(bodyY, 0, { duration: CHIPI_MOTION.dropLength, ease: [0.5, 0, 0.9, 0.6] }));
      const land = window.setTimeout(() => squash(scaleX, scaleY), CHIPI_MOTION.dropLength * 1000);
      return () => { window.clearTimeout(land); runs.forEach((run) => run.stop()); };
    }
    runs.push(animate(scaleX, 1, { type: 'spring', bounce: 0.45, duration: 0.5 }), animate(scaleY, 1, { type: 'spring', bounce: 0.45, duration: 0.5 }));
    return () => runs.forEach((run) => run.stop());
    // Only on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Following the pointer, or a thing on the page.
  useEffect(() => {
    if (reduce || spec.look !== 'follow') return;
    const aim = (tx: number, ty: number) => {
      const r = box.current?.getBoundingClientRect();
      if (!r) return;
      const dx = tx - (r.left + r.width / 2);
      const dy = ty - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / CHIPI_MOTION.followRange);
      rx.set((dx / d) * reach * k);
      ry.set((dy / d) * reach * k);
    };
    if (lookAt) {
      let frame = 0;
      const tick = () => {
        const target = document.querySelector(lookAt)?.getBoundingClientRect();
        if (target) aim(target.left + target.width / 2, target.top + target.height / 2);
      };
      tick();
      const timer = window.setInterval(() => { frame = requestAnimationFrame(tick); }, 250);
      return () => { window.clearInterval(timer); cancelAnimationFrame(frame); };
    }
    const move = (event: PointerEvent) => aim(event.clientX, event.clientY);
    window.addEventListener('pointermove', move, { passive: true });
    return () => window.removeEventListener('pointermove', move);
  }, [spec.look, lookAt, reach, reduce, rx, ry]);

  // Each mood's eyes, lids and body.
  useEffect(() => {
    animate(lid, spec.lid, { duration: spec.lid < 1 ? 0.4 : 0.2 });
    animate(grow, spec.eyes === 'round' ? CHIPI_MOTION.surpriseScale : 1, { type: 'spring', bounce: 0.5, duration: 0.35 });
    if (reduce) return;
    animate(rotate, spec.tilt, { type: 'spring', bounce: 0.3, duration: 0.5 });
    const runs: { stop(): void }[] = [];
    if (typeof spec.look === 'object') {
      rx.set(spec.look.x * reach);
      ry.set(spec.look.y * reach);
    } else if (spec.look === 'scan') {
      ry.set(-reach * 0.35);
      runs.push(animate(rx, [-reach, reach], { duration: CHIPI_MOTION.scanLength, repeat: Infinity, repeatType: 'reverse', ease: 'easeInOut' }));
    }
    if (mood === 'happy' || mood === 'surprised') {
      const height = size * CHIPI_MOTION.hopHeight * (mood === 'surprised' ? 0.5 : 1);
      runs.push(animate(bodyY, [0, -height, 0], { duration: CHIPI_MOTION.hopLength, times: [0, 0.45, 1], ease: ['easeOut', 'easeIn'] }));
      const land = window.setTimeout(() => squash(scaleX, scaleY), CHIPI_MOTION.hopLength * 1000);
      runs.push({ stop: () => window.clearTimeout(land) });
    }
    if (mood === 'wave') {
      runs.push(animate(rotate, [...CHIPI_MOTION.waveAngles], { duration: CHIPI_MOTION.waveLength, ease: 'easeInOut' }));
    }
    return () => {
      runs.forEach((run) => run.stop());
      if (spec.look === 'scan') rx.set(0);
    };
  }, [mood, spec, reach, reduce, size, rx, ry, lid, grow, rotate, bodyY, scaleX, scaleY]);

  // Blinking.
  useEffect(() => {
    if (reduce || spec.lid < 1 || spec.eyes === 'arc') return;
    let timer = 0;
    const [min, max] = CHIPI_MOTION.blinkEvery;
    const blink = () => {
      timer = window.setTimeout(() => {
        animate(lid, [1, 0.1, 1], { duration: CHIPI_MOTION.blinkLength, ease: 'easeInOut' });
        blink();
      }, (min + Math.random() * (max - min)) * 1000);
    };
    blink();
    return () => window.clearTimeout(timer);
  }, [lid, reduce, spec]);

  // Breathing, for the bigger Chipis.
  const breath = useMotionValue(1);
  useEffect(() => {
    if (reduce || !detailed || mood === 'sleepy') return;
    const run = animate(breath, [1, 1 + CHIPI_MOTION.breath, 1], { duration: CHIPI_MOTION.breathPeriod, repeat: Infinity, ease: 'easeInOut' });
    return () => run.stop();
  }, [breath, detailed, mood, reduce]);
  const bodyScaleY = useTransform([scaleY, breath], ([s, b]) => (s as number) * (b as number));

  const shadowScale = useTransform(bodyY, (v) => Math.max(0.35, 1 + v / (size * 0.9)));
  const shadowOpacity = useTransform([bodyY, opacity], ([v, o]) => Math.max(0.15, 1 + (v as number) / (size * 0.9)) * (o as number));

  const colors = CHIPI_TONES[tone];
  const arc = spec.eyes === 'arc';
  const body = (
    <motion.span
      ref={box}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-chipi=""
      className={className ? `relative grid shrink-0 place-items-center ${className}` : 'relative grid shrink-0 place-items-center'}
      style={{ width: size, height: size, y: bodyY, rotate, scaleX, scaleY: bodyScaleY, opacity, originY: 1 } as unknown as CSSProperties}
    >
      <span
        className="absolute inset-0 shadow-xs ring-1 ring-line-strong"
        style={{
          borderRadius: size * CHIPI_SHAPE.radius,
          background: detailed && tone !== 'brand'
            ? `radial-gradient(120% 90% at 30% 12%, color-mix(in oklab, ${colors.face} 84%, white) 0%, ${colors.face} 55%)`
            : colors.face,
        }}
      />
      {detailed && arc ? (
        <span aria-hidden="true" className="absolute inset-0">
          {[-1, 1].map((side) => (
            <motion.span
              key={side}
              className="absolute rounded-full bg-brand"
              initial={{ opacity: 0, scale: 0.4 }}
              animate={{ opacity: CHIPI_SHAPE.cheekOpacity, scale: 1 }}
              style={{
                width: size * CHIPI_SHAPE.cheekWidth,
                height: size * CHIPI_SHAPE.cheekHeight,
                left: size / 2 + side * size * CHIPI_SHAPE.cheekX - (size * CHIPI_SHAPE.cheekWidth) / 2,
                top: size / 2 + size * CHIPI_SHAPE.cheekY,
              }}
            />
          ))}
        </span>
      ) : null}
      <span className="relative flex items-center" style={{ gap: size * CHIPI_SHAPE.eyeGap }}>
        {[0, 1].map((i) =>
          arc ? (
            <motion.svg
              key={`arc${i}`}
              viewBox="0 0 10 8"
              initial={{ opacity: 0, scale: 0.6 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ type: 'spring', bounce: 0.4, duration: 0.4 }}
              style={{ width: eye * 1.7, height: eye * 1.4, x, y }}
            >
              <path d="M1.5 6.5 Q5 0.5 8.5 6.5" fill="none" style={{ stroke: colors.eye }} strokeWidth="2.2" strokeLinecap="round" />
            </motion.svg>
          ) : (
            <motion.span key={`eye${i}`} className="block rounded-full" style={{ width, height, x, y, background: colors.eye }} />
          ),
        )}
      </span>
    </motion.span>
  );
  if (!ground) return body;
  return (
    <span className="relative inline-grid shrink-0 place-items-center">
      <motion.span
        aria-hidden="true"
        className="absolute rounded-[50%] bg-foreground/15 blur-[2px]"
        style={{ width: size * 0.86, height: size * 0.14, bottom: -size * 0.13, scale: shadowScale, opacity: shadowOpacity }}
      />
      {body}
    </span>
  );
}

/**
 * A still Chipi in fixed colors, for drawings of the app (the welcome flow's
 * theme previews), where the face must not follow the live theme.
 */
export function ChipiGlyph({ size, face, eye }: { size: number; face: string; eye: string }) {
  const w = Math.max(1.5, size * CHIPI_SHAPE.eye);
  return (
    <span aria-hidden="true" className="inline-grid shrink-0 place-items-center" style={{ width: size, height: size, borderRadius: size * CHIPI_SHAPE.radius, background: face }}>
      <span className="flex items-center" style={{ gap: size * CHIPI_SHAPE.eyeGap }}>
        <span className="block rounded-full" style={{ width: w, height: w * CHIPI_SHAPE.eyeHeight, background: eye }} />
        <span className="block rounded-full" style={{ width: w, height: w * CHIPI_SHAPE.eyeHeight, background: eye }} />
      </span>
    </span>
  );
}

/** A landing: wide and short, then back with a little bounce. */
function squash(scaleX: ReturnType<typeof useMotionValue<number>>, scaleY: ReturnType<typeof useMotionValue<number>>) {
  const k = CHIPI_MOTION.hopSquash;
  animate(scaleX, [1 + k, 1], { type: 'spring', bounce: 0.5, duration: 0.45 });
  animate(scaleY, [1 - k, 1], { type: 'spring', bounce: 0.5, duration: 0.45 });
}
