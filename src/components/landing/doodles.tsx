import { useRef, type CSSProperties, type ReactNode } from "react"
import { cn } from "@/lib/utils"
import { useInView } from "@/components/landing/motion"

/** Hand-drawn decorations for the landing page. Every doodle is ink
 * (currentColor) so it follows the theme, and is hidden from assistive tech. */

const STROKE = {
  stroke: "currentColor",
  strokeWidth: 2.4,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  fill: "none",
}

/** SVG filter that roughens straight edges into a pencil line. Mount once. */
export function DoodleDefs() {
  return (
    <svg width="0" height="0" className="absolute" aria-hidden focusable="false">
      <defs>
        <filter id="doodle-rough" x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="3" result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale="3.2" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
    </svg>
  )
}

type DoodleKind = "squiggle" | "spiral" | "star" | "loop" | "arrow" | "arrow-down" | "scribble" | "dots" | "zigzag" | "heart" | "burst" | "wave"

const PATHS: Record<DoodleKind, { viewBox: string; body: ReactNode }> = {
  squiggle: {
    viewBox: "0 0 120 30",
    body: <path pathLength={1} d="M4 18c8-12 14-12 20 0s12 12 18 0 12-12 18 0 12 12 18 0 12-12 18 0 10 8 16 2" />,
  },
  wave: {
    viewBox: "0 0 160 20",
    body: <path pathLength={1} d="M3 12c10-6 18-6 26 0s16 6 26 0 18-6 26 0 16 6 26 0 18-6 26 0 12 4 20 0" />,
  },
  zigzag: {
    viewBox: "0 0 100 24",
    body: <path pathLength={1} d="M3 18 13 6l10 12 10-12 10 12 10-12 10 12 10-12 10 12 10-12" />,
  },
  spiral: {
    viewBox: "0 0 60 60",
    body: <path pathLength={1} d="M31 30c0-2-3-2-3 0 0 4 6 4 7 0 1-6-6-9-11-6-7 4-6 15 2 17 10 2 18-6 15-16-3-11-17-14-25-7-9 8-7 24 6 28" />,
  },
  star: {
    viewBox: "0 0 50 50",
    body: <path pathLength={1} d="M25 4c1 9 4 15 9 17 4 2 9 3 12 4-6 1-11 2-14 5s-5 9-7 16c-2-8-4-13-7-16-3-2-8-4-14-5 7-1 11-3 14-5 4-3 6-8 7-16Z" />,
  },
  burst: {
    viewBox: "0 0 50 50",
    body: (
      <>
        <path pathLength={1} d="M25 6v9M25 35v9M6 25h9M35 25h9M12 12l6 6M32 32l6 6M38 12l-6 6M12 38l6-6" />
      </>
    ),
  },
  loop: {
    viewBox: "0 0 140 50",
    body: <path pathLength={1} d="M4 34c18 2 30-4 38-14 6-8 0-16-6-10-7 8 2 22 18 22 20 0 28-16 44-18 12-2 22 4 36 2" />,
  },
  arrow: {
    viewBox: "0 0 110 60",
    body: (
      <>
        <path pathLength={1} d="M6 10c16 30 48 42 90 36" />
        <path pathLength={1} d="M84 36l13 10-15 7" />
      </>
    ),
  },
  "arrow-down": {
    viewBox: "0 0 60 100",
    body: (
      <>
        <path pathLength={1} d="M14 6c30 8 38 34 26 54-5 9-12 18-20 30" />
        <path pathLength={1} d="M14 76l5 15 15-6" />
      </>
    ),
  },
  scribble: {
    viewBox: "0 0 120 60",
    body: <path pathLength={1} d="M60 8C30 6 6 16 8 32c2 16 34 22 64 18 26-4 42-14 38-28C106 8 80 4 54 8c-14 2-24 6-30 10" />,
  },
  dots: {
    viewBox: "0 0 60 30",
    body: (
      <>
        {[6, 22, 38, 54].map((x, i) => (
          <circle key={x} cx={x} cy={i % 2 ? 10 : 20} r="2.2" fill="currentColor" stroke="none" />
        ))}
      </>
    ),
  },
  heart: {
    viewBox: "0 0 50 46",
    body: <path pathLength={1} d="M25 40C10 30 4 22 5 14c1-7 9-11 15-7 3 2 4 4 5 7 1-3 3-6 6-8 7-3 14 1 14 9 0 9-8 17-20 25Z" />,
  },
}

/**
 * A doodle draws itself the first time it scrolls into view. `delay` (ms)
 * staggers it after its neighbours; `float` gives it a slow bob, with the
 * number as the bob's phase in seconds.
 */
export function Doodle({ kind, className, style, rough = true, delay = 0, float }: { kind: DoodleKind; className?: string; style?: CSSProperties; rough?: boolean; delay?: number; float?: number }) {
  const { viewBox, body } = PATHS[kind]
  const ref = useRef<SVGSVGElement>(null)
  const shown = useInView(ref)
  const motion = { "--draw-delay": `${delay}ms`, ...(float === undefined ? {} : { "--float-delay": `${-float}s` }) } as CSSProperties
  return (
    <svg ref={ref} viewBox={viewBox} data-shown={shown || undefined} className={cn("landing-doodle pointer-events-none select-none", float !== undefined && "landing-float", className)} style={{ ...motion, ...style }} aria-hidden focusable="false">
      <g {...STROKE} filter={rough ? "url(#doodle-rough)" : undefined}>{body}</g>
    </svg>
  )
}

/** A wobbly, hand-drawn rectangle sized to its parent. Put it inside a
 * `relative` element; it draws behind the content. */
export function SketchBorder({ className, fillClassName = "fill-card", radius = 14 }: { className?: string; fillClassName?: string; radius?: number }) {
  return (
    <svg className={cn("pointer-events-none absolute inset-0 -z-10 h-full w-full overflow-visible", className)} aria-hidden focusable="false">
      <rect x="1.5" y="1.5" style={{ width: "calc(100% - 3px)", height: "calc(100% - 3px)" }} rx={radius} className={fillClassName} />
      <g filter="url(#doodle-rough)" fill="none" stroke="currentColor" strokeLinecap="round">
        <rect x="1.5" y="1.5" style={{ width: "calc(100% - 3px)", height: "calc(100% - 3px)" }} rx={radius} strokeWidth="1.75" />
        <rect x="3" y="2.5" style={{ width: "calc(100% - 5px)", height: "calc(100% - 4px)" }} rx={radius + 2} strokeWidth="0.8" strokeOpacity="0.45" />
      </g>
    </svg>
  )
}

/** A hand-written note in the Caveat font. */
export function Scrawl({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("font-[Caveat] text-xl leading-none text-foreground/70", className)}>{children}</span>
}

/** Hand-drawn underline that sits under inline text. */
export function ScribbleUnderline({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const ref = useRef<SVGSVGElement>(null)
  const shown = useInView(ref)
  return (
    <span className={cn("relative inline-block", className)}>
      {children}
      <svg ref={ref} viewBox="0 0 300 20" preserveAspectRatio="none" data-shown={shown || undefined} style={{ "--draw-delay": `${delay}ms` } as CSSProperties} className="landing-doodle pointer-events-none absolute -bottom-[0.08em] left-[-2%] h-[0.28em] w-[104%] text-foreground/70" aria-hidden focusable="false">
        <path pathLength={1} d="M4 12c60-8 130-10 200-6 34 2 64 4 92 0M30 16c70-4 150-6 230-2" {...STROKE} strokeWidth={3} filter="url(#doodle-rough)" />
      </svg>
    </span>
  )
}
