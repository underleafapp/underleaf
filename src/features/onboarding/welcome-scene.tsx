import { useEffect, useState, type ReactNode } from 'react';
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react';

import { ChipiGlyph } from '@/features/chipi/chipi';
import { cn } from '@/lib/utils';
import type { WindowMaterial } from '@/lib/window-look';

/**
 * The welcome flow's room: a warm light where Chipi stands, a faint dotted
 * desk, and a few sheets of paper drifting behind, which lean away from the
 * pointer. Purely decorative; nothing here takes clicks.
 */
export function WelcomeBackdrop() {
  const still = useReducedMotion();
  const px = useMotionValue(0);
  const py = useMotionValue(0);
  const sx = useSpring(px, { stiffness: 60, damping: 20 });
  const sy = useSpring(py, { stiffness: 60, damping: 20 });

  useEffect(() => {
    if (still) return;
    const move = (event: PointerEvent) => {
      px.set(event.clientX / window.innerWidth - 0.5);
      py.set(event.clientY / window.innerHeight - 0.5);
    };
    window.addEventListener('pointermove', move, { passive: true });
    return () => window.removeEventListener('pointermove', move);
  }, [px, py, still]);

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <div
        className="absolute inset-0"
        style={{ backgroundImage: 'radial-gradient(55% 75% at 20% 58%, color-mix(in oklab, var(--brand) 16%, transparent) 0%, transparent 70%), radial-gradient(40% 50% at 85% 10%, color-mix(in oklab, var(--brand) 6%, transparent) 0%, transparent 70%)' }}
      />
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: 'radial-gradient(circle, color-mix(in oklab, var(--foreground) 10%, transparent) 1px, transparent 1.3px)',
          backgroundSize: '20px 20px',
          maskImage: 'radial-gradient(70% 80% at 22% 60%, black 0%, transparent 75%)',
        }}
      />
      <Sheet depth={26} x={sx} y={sy} className="left-[34px] top-[96px] -rotate-[9deg]" delay={0} />
      <Sheet depth={-18} x={sx} y={sy} className="left-[226px] top-[70px] rotate-[7deg] scale-75" delay={1.2} />
      <Sheet depth={14} x={sx} y={sy} className="left-[204px] top-[330px] rotate-[12deg] scale-[0.6]" delay={0.6} />
    </div>
  );
}

function Sheet({ depth, x, y, className, delay }: { depth: number; x: ReturnType<typeof useSpring>; y: ReturnType<typeof useSpring>; className: string; delay: number }) {
  const still = useReducedMotion();
  const tx = useTransform(x, (v) => v * depth);
  const ty = useTransform(y, (v) => v * depth);
  return (
    <motion.div className={cn('absolute', className)} style={{ x: tx, y: ty }}>
      <motion.div
        className="h-[92px] w-[70px] rounded-[4px] bg-background/90 p-2 shadow-md ring-1 ring-line"
        animate={still ? undefined : { y: [0, -6, 0] }}
        transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut', delay }}
      >
        <div className="h-1 w-3/5 rounded-full bg-foreground/30" />
        <div className="mt-2 h-0.5 rounded-full bg-foreground/10" />
        <div className="mt-1 h-0.5 w-11/12 rounded-full bg-foreground/10" />
        <div className="mt-1 h-0.5 w-4/5 rounded-full bg-foreground/10" />
        <div className="mt-2 h-0.5 w-2/3 rounded-full bg-brand/45" />
        <div className="mt-1 h-0.5 rounded-full bg-foreground/10" />
        <div className="mt-1 h-0.5 w-3/4 rounded-full bg-foreground/10" />
      </motion.div>
    </motion.div>
  );
}

/**
 * Chipi's line: a speech bubble with a tail toward the stage. The title shows
 * at once; the line under it is typed out, a few letters a frame.
 */
export function SpeechBubble({ title, line, tail = true, children }: { title: string; line: string; tail?: boolean; children?: ReactNode }) {
  const typed = useTyped(line);
  return (
    <motion.div
      layout="position"
      className="relative rounded-2xl bg-background px-5 py-4 shadow-md ring-1 ring-line"
    >
      {tail ? <span aria-hidden="true" className="absolute top-7 -left-[7px] size-3.5 rotate-45 rounded-[3px] bg-background ring-1 ring-line [clip-path:polygon(0_0,0_100%,100%_100%)]" /> : null}
      <h1 className="font-title text-2xl leading-tight tracking-tight">{title}</h1>
      <p className="relative mt-1.5 text-ui leading-relaxed text-muted-foreground">
        {/* The full line holds the bubble's size, so it never grows while typing. */}
        <span className="invisible">{line}</span>
        <span className="absolute inset-0" aria-hidden="true">{typed}</span>
        <span className="sr-only">{line}</span>
      </p>
      {children}
    </motion.div>
  );
}

function useTyped(text: string): string {
  const still = useReducedMotion();
  const [count, setCount] = useState(still ? text.length : 0);
  useEffect(() => {
    if (still) { setCount(text.length); return; }
    setCount(0);
    let frame = 0;
    const started = performance.now();
    const tick = (now: number) => {
      const next = Math.min(text.length, Math.floor((now - started) / 14));
      setCount(next);
      if (next < text.length) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [text, still]);
  return text.slice(0, count);
}

const LIGHT = { desk: '#f1f0ee', page: '#ffffff', ink: 'rgba(0,0,0,0.32)', faint: 'rgba(0,0,0,0.1)', panel: '#f7f6f4', chipi: '#1c1c1c', eye: '#ffffff' };
const DARK = { desk: '#1f1f1f', page: '#2c2c2c', ink: 'rgba(255,255,255,0.42)', faint: 'rgba(255,255,255,0.13)', panel: '#262626', chipi: '#ededed', eye: '#1c1c1c' };

/** A small drawn editor in one theme: the page, and the Agent panel with Chipi in it. */
function ThemePane({ dark }: { dark: boolean }) {
  const c = dark ? DARK : LIGHT;
  return (
    <div className="relative flex h-full flex-1 overflow-hidden" style={{ background: c.desk }}>
      <div className="relative mx-2.5 mt-3.5 flex-1 rounded-t-[3px] shadow-sm" style={{ background: c.page }}>
        <div className="mx-2 mt-2.5 h-1 w-1/2 rounded-full" style={{ background: c.ink }} />
        <div className="mx-2 mt-1.5 h-0.5 rounded-full" style={{ background: c.faint }} />
        <div className="mx-2 mt-1 h-0.5 w-4/5 rounded-full" style={{ background: c.faint }} />
        <div className="mx-2 mt-1 h-0.5 w-3/5 rounded-full bg-brand/60" />
      </div>
      <div className="flex w-[34%] flex-col items-center gap-1 pt-4" style={{ background: c.panel }}>
        <ChipiGlyph size={13} face={c.chipi} eye={c.eye} />
        <div className="h-0.5 w-3/5 rounded-full" style={{ background: c.faint }} />
      </div>
    </div>
  );
}

/** What each choice looks like: a theme, both halves for Automatic, or the window material. */
export function ChoicePreview({ theme, material }: { theme?: 'light' | 'dark' | 'system'; material?: WindowMaterial }) {
  if (material) {
    const glass = material === 'translucent';
    return (
      <div className="relative h-full overflow-hidden rounded-[7px]" style={{ backgroundImage: 'linear-gradient(to bottom right, #7dd3fc, #c4b5fd, #fda4af)' }}>
        <div className={cn('absolute inset-2 flex overflow-hidden rounded-md shadow-md', glass ? 'bg-background/50 backdrop-blur-md' : 'bg-desk')}>
          <div className="my-2 ml-2 flex-1 rounded-[3px] bg-background shadow-sm" />
          <div className="flex w-1/3 flex-col items-center pt-3">
            <ChipiGlyph size={13} face="var(--foreground)" eye="var(--background)" />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="flex h-full overflow-hidden rounded-[7px]">
      {theme === 'system' ? <><ThemePane dark={false} /><ThemePane dark /></> : <ThemePane dark={theme === 'dark'} />}
    </div>
  );
}

/** One option on a step: a drawing, a name and a hint. */
export function Choice({ id, selected, label, hint, onSelect, onHover, children }: {
  id: string;
  selected: boolean;
  label: string;
  hint: string;
  onSelect(): void;
  onHover(id: string | null): void;
  children: ReactNode;
}) {
  return (
    <motion.button
      type="button"
      role="radio"
      aria-checked={selected}
      data-choice={id}
      onClick={onSelect}
      onPointerEnter={() => onHover(id)}
      onPointerLeave={() => onHover(null)}
      onFocus={() => onHover(id)}
      onBlur={() => onHover(null)}
      whileHover={{ y: -3 }}
      whileTap={{ scale: 0.97 }}
      className="group flex min-w-0 flex-1 cursor-default flex-col gap-2 text-left outline-none"
    >
      <span className={cn(
        'block h-[92px] rounded-[10px] p-[3px] ring-1 transition-[box-shadow] duration-150 group-focus-visible:ring-2',
        selected ? 'shadow-md ring-2 ring-brand' : 'ring-line-strong group-hover:shadow-sm',
      )}>
        {children}
      </span>
      <span>
        <span className="block text-ui font-semibold leading-tight">{label}</span>
        <span className="mt-0.5 block text-xs leading-tight text-muted-foreground">{hint}</span>
      </span>
    </motion.button>
  );
}

/**
 * The last step's picture: the editor Chipi is about to move into, with the
 * page on the left and the Agent panel on the right. `slot` is where Chipi
 * lands (the same `layoutId` as on the stage, so it hops across).
 */
export function EditorPreview({ name, slot }: { name: string; slot: ReactNode }) {
  return (
    <div className="rounded-xl bg-desk shadow-lg ring-1 ring-line">
      <div className="flex h-6 items-center gap-1.5 border-b border-line px-2.5">
        {['#ff5f57', '#febc2e', '#28c840'].map((color) => <span key={color} className="size-2 rounded-full" style={{ background: color }} />)}
        <span className="ml-2 text-2xs text-ink-faint">My first document</span>
      </div>
      <div className="flex h-[196px]">
        <div className="flex flex-1 justify-center overflow-hidden pt-4">
          <div className="w-[64%] rounded-t-[3px] bg-background px-4 pt-4 shadow-page">
            <div className="h-1.5 w-1/2 rounded-full bg-foreground/45" />
            {[100, 92, 96, 70].map((w, i) => <div key={i} className="mt-2 h-1 rounded-full bg-foreground/10" style={{ width: `${w}%` }} />)}
            <div className="mt-3 h-1 w-2/5 rounded-full bg-foreground/30" />
            {[96, 88, 60].map((w, i) => <div key={i} className="mt-2 h-1 rounded-full bg-foreground/10" style={{ width: `${w}%` }} />)}
          </div>
        </div>
        <div className="relative z-10 flex w-[40%] flex-col rounded-br-xl border-l border-line bg-background/70 px-3 pt-2.5">
          <div className="flex gap-1">
            <span className="rounded-full bg-fill-selected px-2 py-0.5 text-2xs font-medium">Agent</span>
            <span className="px-1.5 py-0.5 text-2xs text-ink-faint">Insert</span>
            <span className="px-1.5 py-0.5 text-2xs text-ink-faint">Document</span>
          </div>
          <div className="flex flex-1 flex-col items-center justify-center gap-2 pb-2 text-center">
            {slot}
            <p className="font-title text-ui leading-tight">{name ? `What should we work on, ${name}?` : 'What should we work on?'}</p>
          </div>
          <div className="mb-2.5 h-7 truncate rounded-lg bg-background px-2 pt-1.5 text-2xs text-ink-faint ring-1 ring-line">Ask for an edit, a draft or a check…</div>
        </div>
      </div>
    </div>
  );
}
