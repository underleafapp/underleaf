import { useLayoutEffect, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { useReducedMotion } from 'motion/react';

export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const glide = (a: number, b: number, t: number) => (a > 0 && b > 0 ? a * Math.pow(b / a, t) : lerp(a, b, t));

export type Spring = { w: number; z: number };
export type Body = { x: number; v: number };

/** Advances a damped spring body by `dt` seconds toward `target`. */
export function springStep(b: Body, target: number, { w, z }: Spring, dt: number) {
  const a = b.x - target;
  if (z >= 1) {
    const e = Math.exp(-w * dt);
    const k = b.v + w * a;
    b.x = target + (a + k * dt) * e;
    b.v = (b.v - k * w * dt) * e;
    return b;
  }
  const wd = w * Math.sqrt(1 - z * z);
  const e = Math.exp(-z * w * dt);
  const c = Math.cos(wd * dt);
  const s = Math.sin(wd * dt);
  const B = (b.v + z * w * a) / wd;
  b.x = target + e * (a * c + B * s);
  b.v = e * ((B * wd - z * w * a) * c - (a * wd + z * w * B) * s);
  return b;
}

const still = (b: Body, target: number, eps: number) => Math.abs(b.x - target) < eps && Math.abs(b.v) < eps * 12;
const rubber = (d: number, reach: number, s: number) => reach * (1 - 1 / (1 + (s * d) / reach));

function tracker(windowMs = 90) {
  const samples: [number, number][] = [];
  return {
    clear: () => (samples.length = 0),
    add(t: number, x: number) {
      samples.push([t, x]);
      while (samples.length > 2 && t - samples[0]![0] > windowMs) samples.shift();
    },
    read(now: number) {
      const n = samples.length;
      if (n < 2 || now - samples[n - 1]![0] > 60) return 0;
      const mt = samples.reduce((s, p) => s + p[0], 0) / n;
      const mx = samples.reduce((s, p) => s + p[1], 0) / n;
      const num = samples.reduce((s, p) => s + (p[0] - mt) * (p[1] - mx), 0);
      const den = samples.reduce((s, p) => s + (p[0] - mt) ** 2, 0);
      return den > 0 ? (num / den) * 1000 : 0;
    },
  };
}

export type FrameInfo = { dt: number; mode: Mode; live: boolean };
export type Mode = 'rest' | 'held' | 'coast' | 'settle' | 'sweep';
type Live<T> = T | (() => T);
const resolveLive = <T,>(v: Live<T>): T => (typeof v === 'function' ? (v as () => T)() : v);

export type DetentOptions = {
  value: number;
  stops?: Live<number[]>;
  min?: number;
  max?: number;
  magnet?: number;
  reach?: number;
  throw?: number;
  spring?: Spring;
  catch?: Spring;
  reduce?: Live<boolean>;
  onFrame: (x: number, v: number, info: FrameInfo) => boolean | void;
  onStop?: (i: number) => void;
  onRest?: (x: number, i: number) => void;
};

export type Detent = ReturnType<typeof createDetent>;

const SPRING: Spring = { w: 17, z: 0.92 };
const CATCH: Spring = { w: 24, z: 1 };
const MOMENTUM = 1;

/** Detent physics engine: magnetic stops, momentum flicks, rubber-band ends, and spring settle. */
export function createDetent(read: () => DetentOptions) {
  const init = read();
  const body: Body = { x: init.value, v: 0 };
  const residual: Body = { x: 0, v: 0 };
  const track = tracker();
  let mode: Mode = 'rest';
  let hand = init.value;
  let target = init.value;
  let spring = SPRING;
  let friction = 4;
  let frame = 0;
  let then = 0;
  let stop = -1;
  let shown = init.value;
  let keyAt = 0;

  const span = () => {
    const given = read();
    const o = {
      ...given,
      stops: given.stops === undefined ? undefined : resolveLive(given.stops),
      reduce: given.reduce === undefined ? undefined : resolveLive(given.reduce),
    };
    const s = o.stops;
    return { o, s, lo: o.min ?? s?.[0] ?? -Infinity, hi: o.max ?? s?.[s.length - 1] ?? Infinity, m: o.reduce ? 0 : o.magnet ?? 0, reach: o.reach ?? ((s && s.length > 1 ? s[1]! - s[0]! : 1) * 0.5) };
  };

  const out = (u: number) => {
    const { s, lo, hi, m, reach } = span();
    if (u < lo) return lo - rubber(lo - u, reach, 1 - m);
    if (u > hi) return hi + rubber(u - hi, reach, 1 - m);
    if (!s || s.length < 2 || !m) return u;
    let i = 0;
    while (i < s.length - 2 && u > s[i + 1]!) i++;
    const t = (u - s[i]!) / (s[i + 1]! - s[i]!);
    return s[i]! + (s[i + 1]! - s[i]!) * (t - (m * Math.sin(2 * Math.PI * t)) / (2 * Math.PI));
  };

  const slope = (u: number) => {
    const e = 1e-4;
    return (out(u + e) - out(u - e)) / (2 * e);
  };

  const nearest = (x: number) => {
    const { s, lo, hi } = span();
    if (!s?.length) return { i: -1, value: clamp(x, lo, hi) };
    let i = 0;
    for (let k = 1; k < s.length; k++) if (Math.abs(s[k]! - x) < Math.abs(s[i]! - x)) i = k;
    return { i, value: s[i]! };
  };

  const start = () => {
    if (frame || typeof requestAnimationFrame === 'undefined') return;
    then = performance.now();
    frame = requestAnimationFrame(loop);
  };

  const land = () => {
    mode = 'rest';
    body.x = target;
    body.v = 0;
  };

  const emit = (dt: number) => {
    const { o } = span();
    const x = out(body.x);
    const v = slope(body.x) * body.v;
    shown = x;
    const n = nearest(x).i;
    if (n !== stop) {
      if (stop >= 0) o.onStop?.(n);
      stop = n;
    }
    return o.onFrame(x, v, { dt, mode, live: mode === 'held' || mode === 'coast' });
  };

  const gap = () => {
    const { s } = span();
    return s && s.length > 1 ? (s[s.length - 1]! - s[0]!) / (s.length - 1) : 1;
  };

  const advance = (dt: number, now: number) => {
    const { o } = span();
    if (mode === 'held') {
      springStep(residual, 0, o.catch ?? CATCH, dt);
      body.x = hand + residual.x;
      body.v = track.read(now) + residual.v;
      return false;
    }
    if (mode === 'coast') {
      const e = Math.exp(-friction * dt);
      body.x += (body.v / friction) * (1 - e);
      body.v *= e;
      const left = Math.abs(target - body.x);
      if (left < gap() * 0.7 || Math.abs(body.v) < 0.35 * gap() || Math.sign(target - body.x) !== Math.sign(body.v)) mode = 'settle';
      return false;
    }
    if (mode === 'settle') {
      springStep(body, target, spring, dt);
      if (still(body, target, gap() * 0.0015)) {
        land();
        return true;
      }
    }
    return false;
  };

  function loop(now: number) {
    frame = 0;
    const dt = clamp((now - then) / 1000, 1 / 240, 0.05);
    then = now;
    const landed = mode !== 'rest' && advance(dt, now);
    const more = emit(dt);
    if (landed) {
      const { o } = span();
      o.onRest?.(out(body.x), nearest(out(body.x)).i);
    }
    if (mode !== 'rest' || more) frame = requestAnimationFrame(loop);
  }

  const landing = (s: Spring, v: number): Spring => (Math.abs(v) > gap() * MOMENTUM ? s : { ...s, z: 1 });

  const launch = () => {
    const away = target - body.x;
    if (Math.abs(away) > gap() * 1.6 && Math.sign(away) === Math.sign(body.v)) {
      friction = clamp(Math.abs(body.v / away), 2.5, 9);
      mode = 'coast';
    } else mode = 'settle';
    start();
  };

  const to = (value: number, opts: { spring?: Spring; instant?: boolean; velocity?: number } = {}) => {
    const { o, lo, hi } = span();
    target = clamp(value, lo, hi);
    if (opts.velocity !== undefined) body.v = opts.velocity;
    if (opts.instant || o.reduce) {
      land();
      emit(0);
      o.onRest?.(target, nearest(target).i);
      return;
    }
    if (mode === 'held') {
      body.x = hand + residual.x;
      residual.x = residual.v = 0;
    }
    spring = opts.spring ?? landing(o.spring ?? SPRING, opts.velocity ?? 0);
    mode = 'settle';
    start();
  };

  return {
    get: () => shown,
    place: () => body.x + (mode === 'rest' ? 0 : body.v / (span().o.catch ?? CATCH).w),
    mode: () => mode,
    target: () => target,
    nearest,
    to,
    grab(place: number) {
      const { o } = span();
      residual.x = o.reduce ? 0 : body.x - place;
      residual.v = o.reduce ? 0 : body.v;
      hand = place;
      track.clear();
      track.add(performance.now(), place);
      mode = 'held';
      start();
    },
    drag(place: number) {
      if (mode !== 'held') return;
      hand = place;
      track.add(performance.now(), place);
    },
    release({ flick = true, home }: { flick?: boolean; home?: number } = {}) {
      if (mode !== 'held') return;
      const { o, lo, hi } = span();
      const flung = flick ? track.read(performance.now()) : 0;
      body.x = hand + residual.x;
      body.v = flung + residual.v;
      residual.x = residual.v = 0;
      const rest = home ?? nearest(clamp(body.x + flung * (o.throw ?? 0.16), lo, hi)).value;
      target = rest;
      spring = landing(o.spring ?? SPRING, body.v);
      if (o.reduce) {
        to(rest);
        return;
      }
      launch();
    },
    step(by: number, repeat = false) {
      const { s, lo, hi } = span();
      const now = performance.now();
      const quick = repeat || now - keyAt < 110;
      keyAt = now;
      const from = mode === 'rest' ? body.x : target;
      const next = s ? s[clamp(nearest(from).i + by, 0, s.length - 1)]! : clamp(from + by, lo, hi);
      to(next, { instant: quick });
      return next;
    },
    dispose() {
      cancelAnimationFrame(frame);
      frame = 0;
    },
  };
}

/** React hook binding a Detent physics controller to component state. */
export function useDetent(options: Omit<DetentOptions, 'reduce'>) {
  const reduce = !!useReducedMotion();
  const [[d, update]] = useState(() => {
    let latest: DetentOptions = { ...options, reduce };
    return [createDetent(() => latest), (next: DetentOptions) => (latest = next)] as const;
  });
  useLayoutEffect(() => {
    update({ ...options, reduce });
  });
  useLayoutEffect(() => () => d.dispose(), [d]);
  return d;
}

export type DragConfig = {
  box: () => HTMLElement | null;
  units: Live<number>;
  onTap?: (fraction: number) => void;
  onGrab?: () => void;
};

const SLOP = { mouse: 5, touch: 10 };

/** Pointer drag + tap gesture adapter for a horizontal Detent track. */
export function dragProps(d: Detent, read: () => DragConfig) {
  let press: { id: number; px: number; py: number; from: number; moved: boolean; held: boolean } | null = null;
  const place = (e: ReactPointerEvent) => {
    const c = read();
    const r = c.box()?.getBoundingClientRect();
    if (!r) return null;
    const size = r.width || 1;
    return { fraction: (e.clientX - r.left) / size, px: e.clientX, unit: size / resolveLive(c.units), c };
  };
  const hand = (e: ReactPointerEvent) => {
    const p = place(e);
    if (!p || !press) return null;
    return press.from + (p.px - press.px) / p.unit;
  };
  const take = (e: ReactPointerEvent) => {
    if (!press) return;
    const at = hand(e);
    if (at === null) return;
    press.held = true;
    read().onGrab?.();
    d.grab(at);
  };
  return {
    onPointerDown(e: ReactPointerEvent) {
      if (e.button) return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      press = { id: e.pointerId, px: e.clientX, py: e.clientY, from: d.place(), moved: false, held: false };
      if (e.pointerType !== 'touch') take(e);
    },
    onPointerMove(e: ReactPointerEvent) {
      if (!press || e.pointerId !== press.id) return;
      if (!press.moved && Math.hypot(e.clientX - press.px, e.clientY - press.py) > (e.pointerType === 'touch' ? SLOP.touch : SLOP.mouse)) press.moved = true;
      if (!press.held && press.moved) take(e);
      const at = hand(e);
      if (at !== null && press.held) d.drag(at);
    },
    onPointerUp(e: ReactPointerEvent) {
      if (!press || e.pointerId !== press.id) return;
      const { moved, held } = press;
      const p = place(e);
      const c = read();
      press = null;
      if (!moved && c.onTap && p) {
        if (held) d.release({ flick: false, home: d.get() });
        c.onTap(p.fraction);
      } else if (held) d.release();
    },
    onPointerCancel(e: ReactPointerEvent) {
      if (!press || e.pointerId !== press.id) return;
      const { held } = press;
      press = null;
      if (held) d.release({ flick: false });
    },
  };
}

export const stepKey = (d: Detent, e: KeyboardEvent, keys: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 }) => {
  const by = keys[e.key];
  if (!by) return false;
  e.preventDefault();
  d.step(by, e.repeat);
  return true;
};
