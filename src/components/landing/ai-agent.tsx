import { useRef } from "react"
import { PlugsConnectedIcon, QuotesIcon } from "@phosphor-icons/react"
import { SectionHeading } from "@/components/landing/section-heading"
import { cn } from "@/lib/utils"
import { Reveal, useLoop } from "@/components/landing/motion"

type Kind = "step" | "error" | "ok"

/** The same job, a new section with a figure, done both ways. */
const LATEX: ReadonlyArray<{ kind: Kind; text: string }> = [
  { kind: "step", text: "Writes the section as LaTeX code" },
  { kind: "step", text: "Compiles the file" },
  { kind: "error", text: "Undefined control sequence, line 214" },
  { kind: "step", text: "Fixes the code, compiles again" },
  { kind: "step", text: "Renders the pages as images to look" },
  { kind: "error", text: "The table runs off the page" },
  { kind: "step", text: "Tries new column widths" },
  { kind: "step", text: "Compiles again, looks again" },
  { kind: "ok", text: "Done" },
]

const UNDERLEAF: ReadonlyArray<{ kind: Kind; text: string }> = [
  { kind: "step", text: "Writes the section in plain Markdown" },
  { kind: "error", text: "Told right away: Figure 3 is mentioned but missing" },
  { kind: "step", text: "Adds Figure 3" },
  { kind: "ok", text: "Everything checks out" },
]

const HOLD = 5

function Track({ title, lines, frame, highlight }: { title: string; lines: typeof LATEX; frame: number; highlight?: boolean }) {
  const shown = Math.min(frame + 1, lines.length)
  const done = shown === lines.length
  return (
    <div className="flex flex-col">
      <div className="flex items-baseline justify-between border-b border-[rgb(15_15_25/0.1)] pb-3 dark:border-white/10">
        <p className={cn("text-sm font-medium", highlight ? "text-foreground" : "text-muted-foreground")}>{title}</p>
        <p className="font-mono text-xs tabular-nums text-muted-foreground">
          <span className={cn("text-base", highlight ? "text-foreground" : "text-foreground/70")}>{shown}</span> {shown === 1 ? "step" : "steps"}
          {done && <span className={cn("ml-2", highlight ? "text-emerald-600" : "text-muted-foreground")}>· finished</span>}
        </p>
      </div>
      <ol className="mt-1">
        {lines.map((line, index) => (
          <li key={line.text} className="landing-step flex items-center gap-3 border-b border-dashed border-[rgb(15_15_25/0.08)] py-2.5 text-[13px] dark:border-white/8" data-on={index < shown || undefined}>
            <span
              className={cn(
                "size-1.5 shrink-0 rounded-full",
                line.kind === "step" && "bg-foreground/30",
                line.kind === "error" && "bg-red-500",
                line.kind === "ok" && "bg-emerald-500",
              )}
              aria-hidden
            />
            <span className={cn(line.kind === "error" ? "text-red-600" : line.kind === "ok" ? "font-medium text-emerald-700" : "text-foreground/80")}>{line.text}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

const AGENT_POINTS = [
  {
    icon: PlugsConnectedIcon,
    title: "The agent you already pay for",
    description: "Pick it in the side panel. It runs on your computer, on your own plan.",
  },
  {
    icon: QuotesIcon,
    title: "Quick help on any sentence",
    description: "Select text to rewrite, shorten or fix grammar, or turn it into a table, chart or diagram.",
  },
]

/**
 * A race: the same edit made through LaTeX or Word and through Underleaf,
 * one step per tick, side by side.
 */
export function AiAgent() {
  const ref = useRef<HTMLDivElement>(null)
  const frame = useLoop(ref, LATEX.length + HOLD, 750)
  return (
    <section id="ai" className="w-full max-w-5xl mx-auto scroll-mt-24">
      <SectionHeading
        title="Faster and cheaper than LaTeX or Word"
        description="To edit LaTeX or Word, your agent writes code, then renders the file to see what happened. In Underleaf it writes plain Markdown and is told what to fix."
      />

      <Reveal className="mt-10 md:mt-16">
        <div ref={ref} className="grid gap-10 md:grid-cols-2 md:gap-14" aria-label="The same edit made in LaTeX or Word and in Underleaf, step by step">
          <Track title="LaTeX or Word" lines={LATEX} frame={frame} />
          <Track title="Underleaf" lines={UNDERLEAF} frame={frame} highlight />
        </div>
      </Reveal>

      <div className="mt-14 grid gap-8 md:grid-cols-3 md:gap-10">
        <Reveal className="space-y-2">
          <h3 className="font-display text-xl font-medium text-foreground">Mistakes caught before you see them</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">
            A missing figure, a source that doesn’t exist, a page limit gone over: your agent is told right away and fixes it.
          </p>
        </Reveal>
        {AGENT_POINTS.map((point, index) => (
          <Reveal key={point.title} delay={120 * (index + 1)} className="space-y-2">
            <h3 className="flex items-center gap-2 font-display text-xl font-medium text-foreground">
              <point.icon className="size-5 text-foreground/60" />
              {point.title}
            </h3>
            <p className="text-sm leading-relaxed text-muted-foreground">{point.description}</p>
          </Reveal>
        ))}
      </div>
    </section>
  )
}
