import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/** Shared drawing primitives for the landing page artwork. Everything is
 * built from theme tokens so it reads in light and dark mode. */

export function WindowFrame({ title, className, children }: { title: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn("overflow-hidden rounded-2xl border border-border/70 bg-card shadow-2xl shadow-foreground/10 ring-1 ring-foreground/5", className)}>
      <div className="flex items-center gap-1.5 border-b border-border/60 bg-muted/40 px-4 py-2.5">
        <span className="size-2.5 rounded-full bg-foreground/15" />
        <span className="size-2.5 rounded-full bg-foreground/15" />
        <span className="size-2.5 rounded-full bg-foreground/15" />
        <span className="ml-3 truncate text-[11px] font-medium text-muted-foreground">{title}</span>
      </div>
      {children}
    </div>
  )
}

/** A collaborator's caret with a name flag, as drawn in the live editor. */
export function Caret({ name, className, colorClassName }: { name: string; className?: string; colorClassName: string }) {
  return (
    <span className={cn("relative inline-block h-[1.1em] w-[2px] align-text-bottom", colorClassName, className)} aria-hidden>
      <span className={cn("absolute -top-4 left-0 whitespace-nowrap rounded-[4px] rounded-bl-none px-1.5 py-px font-sans text-[9px] font-semibold not-italic leading-tight text-white", colorClassName)}>
        {name}
      </span>
    </span>
  )
}

/** Placeholder text lines; widths are percentages. */
export function TextLines({ widths, tone = "ui", className }: { widths: number[]; tone?: "ui" | "paper"; className?: string }) {
  return (
    <div className={cn("space-y-[5px]", className)} aria-hidden>
      {widths.map((width, index) => (
        <div
          key={index}
          className={cn("rounded-full", tone === "paper" ? "h-[3px] bg-neutral-300" : "h-1.5 bg-foreground/12")}
          style={{ width: `${width}%` }}
        />
      ))}
    </div>
  )
}

const SERIES = [
  { points: [8, 10, 13, 17, 24, 34, 50], className: "text-current", dashed: false },
  { points: [8, 9, 10, 12, 14, 17, 21], className: "text-current opacity-45", dashed: true },
]

/** A small two-series line chart with gridlines, used as a figure. */
export function LineChartArt({ className }: { className?: string }) {
  const width = 200
  const height = 80
  const toPath = (points: number[]) =>
    points
      .map((value, index) => {
        const x = 8 + (index * (width - 16)) / (points.length - 1)
        const y = height - 8 - (value / 55) * (height - 16)
        return `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`
      })
      .join(" ")

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className={cn("text-foreground", className)} fill="none" aria-hidden preserveAspectRatio="none">
      {[0, 1, 2, 3].map((row) => (
        <line key={row} x1="8" x2={width - 8} y1={8 + row * 21.3} y2={8 + row * 21.3} stroke="currentColor" strokeOpacity="0.1" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      ))}
      {SERIES.map((series, index) => (
        <g key={index} className={series.className}>
          <path d={toPath(series.points)} stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" strokeDasharray={series.dashed ? "4 3" : undefined} vectorEffect="non-scaling-stroke" />
        </g>
      ))}
    </svg>
  )
}

/** Miniature chart thumbnails for the chart-and-figure block. */
export function MiniCharts({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 40" className={cn("text-foreground", className)} fill="none" aria-hidden>
      {[14, 22, 18, 30].map((h, i) => (
        <rect key={i} x={4 + i * 7} y={36 - h} width="5" height={h} rx="1" className="fill-current" opacity={0.25 + i * 0.15} />
      ))}
      <path d="M40 30 L50 22 L58 25 L68 12 L76 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="98" cy="22" r="14" className="fill-current" opacity="0.15" />
      <path d="M98 22 L98 8 A14 14 0 0 1 111.3 26.3 Z" className="fill-current" opacity="0.6" />
    </svg>
  )
}

/** A page thumbnail for the template cards. */
export function PageThumb({ variant }: { variant: "article" | "conference" | "thesis" | "blank" }) {
  return (
    <div className="mx-auto aspect-[1/1.3] w-full max-w-[150px] rounded-[3px] bg-white p-3 shadow-md ring-1 ring-black/5 transition-transform duration-300 group-hover:-translate-y-1 group-hover:rotate-[-1deg] dark:bg-[oklch(0.95_0_0)]" aria-hidden>
      {variant === "blank" ? (
        <div className="grid h-full place-items-center rounded-sm border border-dashed border-neutral-300">
          <span className="text-lg leading-none text-neutral-400">+</span>
        </div>
      ) : variant === "thesis" ? (
        <div className="flex h-full flex-col px-2 pt-6">
          <p className="text-[5px] uppercase tracking-[0.2em] text-neutral-500">Chapter 2</p>
          <p className="mt-1 font-display text-[10px] leading-tight text-neutral-900">Related work</p>
          <div className="mt-3 space-y-[4px]">
            {[100, 96, 100, 90, 100, 94, 70].map((w, i) => (
              <div key={i} className="h-[2px] rounded-full bg-neutral-300" style={{ width: `${w}%` }} />
            ))}
          </div>
          <p className="mt-2 text-[5.5px] font-semibold text-neutral-700">2.1 Background</p>
          <div className="mt-1 space-y-[4px]">
            {[100, 88, 95].map((w, i) => (
              <div key={i} className="h-[2px] rounded-full bg-neutral-300" style={{ width: `${w}%` }} />
            ))}
          </div>
        </div>
      ) : (
        <div className="flex h-full flex-col">
          <p className="text-center font-display text-[8px] leading-tight text-neutral-900">On noisy comparisons</p>
          <div className="mx-auto mt-1 h-[2px] w-1/2 rounded-full bg-neutral-300" />
          <div className="mx-auto mt-2 w-4/5 space-y-[3px]">
            {[100, 94, 80].map((w, i) => (
              <div key={i} className="h-[2px] rounded-full bg-neutral-300" style={{ width: `${w}%` }} />
            ))}
          </div>
          <div className={cn("mt-2.5 grid gap-1.5", variant === "conference" ? "grid-cols-2" : "grid-cols-1")}>
            {(variant === "conference" ? [0, 1] : [0]).map((col) => (
              <div key={col} className="space-y-[3px]">
                <div className="h-[3px] w-2/5 rounded-full bg-neutral-500" />
                {[100, 92, 98, 86, 100, 90].map((w, i) => (
                  <div key={i} className="h-[2px] rounded-full bg-neutral-300" style={{ width: `${w}%` }} />
                ))}
                {col === 0 && <div className="my-1 h-5 rounded-[2px] bg-neutral-200" />}
                {[100, 80].map((w, i) => (
                  <div key={`b${i}`} className="h-[2px] rounded-full bg-neutral-300" style={{ width: `${w}%` }} />
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
