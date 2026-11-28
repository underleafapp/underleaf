import type { CSSProperties, ReactNode } from "react"
import { interpolate, useCurrentFrame } from "remotion"
import { ease } from "./timing"

// The landing's hand-drawn doodles (src/components/landing/doodles.tsx), drawn
// by the frame instead of on scroll: each stroke draws itself from `at`, and
// `float` gives it a slow bob.

export type DoodleKind = "squiggle" | "spiral" | "star" | "loop" | "arrow" | "arrow-down" | "scribble" | "dots" | "zigzag" | "heart" | "burst" | "wave" | "underline"

const PATHS: Record<DoodleKind, { viewBox: string; d: string[]; dots?: Array<[number, number]> }> = {
  squiggle: { viewBox: "0 0 120 30", d: ["M4 18c8-12 14-12 20 0s12 12 18 0 12-12 18 0 12 12 18 0 12-12 18 0 10 8 16 2"] },
  wave: { viewBox: "0 0 160 20", d: ["M3 12c10-6 18-6 26 0s16 6 26 0 18-6 26 0 16 6 26 0 18-6 26 0 12 4 20 0"] },
  zigzag: { viewBox: "0 0 100 24", d: ["M3 18 13 6l10 12 10-12 10 12 10-12 10 12 10-12 10 12 10-12"] },
  spiral: { viewBox: "0 0 60 60", d: ["M31 30c0-2-3-2-3 0 0 4 6 4 7 0 1-6-6-9-11-6-7 4-6 15 2 17 10 2 18-6 15-16-3-11-17-14-25-7-9 8-7 24 6 28"] },
  star: { viewBox: "0 0 50 50", d: ["M25 4c1 9 4 15 9 17 4 2 9 3 12 4-6 1-11 2-14 5s-5 9-7 16c-2-8-4-13-7-16-3-2-8-4-14-5 7-1 11-3 14-5 4-3 6-8 7-16Z"] },
  burst: { viewBox: "0 0 50 50", d: ["M25 6v9M25 35v9M6 25h9M35 25h9M12 12l6 6M32 32l6 6M38 12l-6 6M12 38l6-6"] },
  loop: { viewBox: "0 0 140 50", d: ["M4 34c18 2 30-4 38-14 6-8 0-16-6-10-7 8 2 22 18 22 20 0 28-16 44-18 12-2 22 4 36 2"] },
  arrow: { viewBox: "0 0 110 60", d: ["M6 10c16 30 48 42 90 36", "M84 36l13 10-15 7"] },
  "arrow-down": { viewBox: "0 0 60 100", d: ["M14 6c30 8 38 34 26 54-5 9-12 18-20 30", "M14 76l5 15 15-6"] },
  scribble: { viewBox: "0 0 120 60", d: ["M60 8C30 6 6 16 8 32c2 16 34 22 64 18 26-4 42-14 38-28C106 8 80 4 54 8c-14 2-24 6-30 10"] },
  dots: { viewBox: "0 0 60 30", d: [], dots: [[6, 20], [22, 10], [38, 20], [54, 10]] },
  heart: { viewBox: "0 0 50 46", d: ["M25 40C10 30 4 22 5 14c1-7 9-11 15-7 3 2 4 4 5 7 1-3 3-6 6-8 7-3 14 1 14 9 0 9-8 17-20 25Z"] },
  underline: { viewBox: "0 0 300 20", d: ["M4 12c60-8 130-10 200-6 34 2 64 4 92 0", "M30 16c70-4 150-6 230-2"] },
}

/** Mount once: roughens strokes into a pencil line. */
export function DoodleDefs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden>
      <defs>
        <filter id="doodle-rough" x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="3" result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale="3.2" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
    </svg>
  )
}

export function Doodle({ kind, at = 0, dur = 16, out, style, width = 3, float }: { kind: DoodleKind; at?: number; dur?: number; out?: number; style?: CSSProperties; width?: number; float?: number }) {
  const frame = useCurrentFrame()
  const { viewBox, d, dots } = PATHS[kind]
  const draw = interpolate(frame, [at, at + dur], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease.draw })
  const gone = out === undefined ? 0 : interpolate(frame, [out, out + 10], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
  const bob = float === undefined ? 0 : Math.sin((frame + float * 30) / 28) * 6
  const per = d.length ? 1 / d.length : 1
  return (
    <svg viewBox={viewBox} style={{ position: "absolute", overflow: "visible", color: "#2b2b2b", opacity: 1 - gone, translate: `0 ${bob}px`, ...style }} aria-hidden>
      <g fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" filter="url(#doodle-rough)">
        {d.map((path, i) => {
          const local = Math.max(0, Math.min(1, (draw - i * per) / per))
          return <path key={i} d={path} pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - local} />
        })}
        {dots?.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={2.4} fill="currentColor" stroke="none" style={{ opacity: draw > i / dots.length ? 1 : 0 }} />
        ))}
      </g>
    </svg>
  )
}

export function Scrawl({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return <span style={{ fontFamily: "Caveat", fontWeight: 600, lineHeight: 1, color: "rgb(43 43 43 / 0.72)", ...style }}>{children}</span>
}
