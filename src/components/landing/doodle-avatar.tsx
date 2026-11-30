import { useId } from "react"
import { cn } from "@/lib/utils"

/** Hand-drawn avatars generated from a name. The same name always draws the
 * same face; ink follows the theme and the tint is one of a few soft paper
 * colors. */

const TINTS = [
  "fill-[oklch(0.9_0.06_235)] dark:fill-[oklch(0.42_0.07_235)]",
  "fill-[oklch(0.9_0.07_55)] dark:fill-[oklch(0.45_0.08_55)]",
  "fill-[oklch(0.91_0.07_150)] dark:fill-[oklch(0.42_0.07_150)]",
  "fill-[oklch(0.9_0.06_300)] dark:fill-[oklch(0.42_0.07_300)]",
  "fill-[oklch(0.93_0.08_95)] dark:fill-[oklch(0.46_0.08_95)]",
  "fill-[oklch(0.9_0.06_15)] dark:fill-[oklch(0.44_0.08_15)]",
]

const HEADS = [
  "M32 10c13 0 22 9 22 22s-9 23-22 23-22-10-22-23 9-22 22-22Z",
  "M31 9c14-1 24 8 23 23-1 14-10 23-23 23-12 0-22-9-22-22 0-14 9-23 22-24Z",
  "M33 10c12 1 21 10 20 23-1 12-9 21-21 21-13 0-22-10-21-23 1-12 9-22 22-21Z",
]

const HAIR = [
  // scribbled curls
  <path key="curls" d="M12 26c-2-8 4-16 10-14 1-5 9-7 12-2 4-4 12-2 12 4 6 0 9 7 6 12" />,
  // fringe
  <path key="fringe" d="M11 28c4-12 14-18 26-16 8 1 14 7 16 15M20 15c2 6 6 9 11 10M30 13c2 5 6 8 12 9" />,
  // bun
  <g key="bun"><circle cx="32" cy="6" r="5" /><path d="M12 26c4-10 12-15 21-15 10 0 17 6 20 15" /></g>,
  // spikes
  <path key="spikes" d="M12 24l4-10 5 6 4-11 5 8 5-10 4 9 6-7 2 9 5-4" />,
  // beanie
  <g key="beanie"><path d="M11 25c2-10 10-16 21-16s19 6 21 16Z" /><path d="M11 25h42" /><circle cx="32" cy="7" r="3" /></g>,
  // side part
  <path key="part" d="M10 30c0-12 9-20 22-20 9 0 16 4 20 12-8-1-16-4-21-9-3 6-10 12-21 17Z" />,
]

const EYES = [
  <g key="dots"><circle cx="25" cy="33" r="2" fill="currentColor" stroke="none" /><circle cx="39" cy="33" r="2" fill="currentColor" stroke="none" /></g>,
  <g key="happy"><path d="M22 34c2-3 5-3 6 0M36 34c2-3 5-3 6 0" /></g>,
  <g key="glasses"><circle cx="25" cy="33" r="5" /><circle cx="39" cy="33" r="5" /><path d="M30 33h4" /><circle cx="25" cy="33" r="1.4" fill="currentColor" stroke="none" /><circle cx="39" cy="33" r="1.4" fill="currentColor" stroke="none" /></g>,
  <g key="wink"><circle cx="25" cy="33" r="2" fill="currentColor" stroke="none" /><path d="M36 33h6" /></g>,
]

const MOUTHS = [
  <path key="smile" d="M26 42c3 4 9 4 12 0" />,
  <path key="grin" d="M25 41c2 6 12 6 14 0Z" />,
  <circle key="o" cx="32" cy="43" r="2.5" />,
  <path key="smirk" d="M27 43c4 1 8 0 11-3" />,
]

function hash(seed: string): number {
  let value = 2166136261
  for (let index = 0; index < seed.length; index += 1) {
    value ^= seed.charCodeAt(index)
    value = Math.imul(value, 16777619)
  }
  return value >>> 0
}

export function DoodleAvatar({ name, className, ring = true }: { name: string; className?: string; ring?: boolean }) {
  const h = hash(name)
  const pick = <T,>(list: readonly T[], shift: number) => list[(h >>> shift) % list.length]
  const cheeks = (h >>> 20) % 3 === 0
  const roughId = useId()

  return (
    <svg viewBox="0 0 64 64" className={cn("size-10 shrink-0 text-foreground", className)} role="img" aria-label={`${name} avatar`}>
      <defs>
        <filter id={roughId} x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="3" result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale="3.2" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
      <g filter={`url(#${roughId})`}>
        <path d={pick(HEADS, 0)} className={pick(TINTS, 4)} />
        <g fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d={pick(HEADS, 0)} />
          {pick(HAIR, 8)}
          {pick(EYES, 12)}
          {pick(MOUTHS, 16)}
          {cheeks && <path d="M17 40h3M44 40h3" strokeOpacity="0.5" />}
        </g>
      </g>
      {ring && <circle cx="32" cy="32" r="31" fill="none" stroke="currentColor" strokeOpacity="0.08" />}
    </svg>
  )
}
