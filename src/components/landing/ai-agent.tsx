import { useRef } from "react"
import { PlugsConnectedIcon, QuotesIcon } from "@phosphor-icons/react"
import { SectionHeading } from "@/components/landing/section-heading"
import { cn } from "@/lib/utils"
import { Reveal, useLoop } from "@/components/landing/motion"

type Kind = "step" | "error" | "ok"
type Line = { kind: Kind; text: string; tag: string }

/** The same job, a new section with a figure, done both ways. */
const LATEX: ReadonlyArray<Line> = [
  { kind: "step", text: "Writes the section as LaTeX code", tag: "code" },
  { kind: "step", text: "Compiles the file", tag: "compile" },
  { kind: "error", text: "Undefined control sequence, line 214", tag: "error" },
  { kind: "step", text: "Fixes the code, compiles again", tag: "compile" },
  { kind: "step", text: "Renders the pages as images to look", tag: "images" },
  { kind: "error", text: "The table runs off the page", tag: "error" },
  { kind: "step", text: "Tries new column widths", tag: "code" },
  { kind: "step", text: "Compiles again, looks again", tag: "compile" },
]

const UNDERLEAF: ReadonlyArray<Line> = [
  { kind: "step", text: "Writes the section in plain Markdown", tag: "markdown" },
  { kind: "error", text: "Told right away: Figure 3 is mentioned but missing", tag: "check" },
  { kind: "step", text: "Adds Figure 3", tag: "markdown" },
  { kind: "ok", text: "Everything checks out", tag: "check" },
]

const HOLD = 5

/** A torn, zigzag bottom edge for the receipt paper. */
const TORN_EDGE = {
  WebkitMask: "conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) 50% / 14px 100%",
  mask: "conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) 50% / 14px 100%",
}

/**
 * One receipt: what the agent spent on the job, one turn per line, printed
 * as the race runs. Errors carry a proofreader's squiggle.
 */
function Receipt({ title, lines, frame, stamp, className }: { title: string; lines: ReadonlyArray<Line>; frame: number; stamp?: string; className?: string }) {
  const shown = Math.min(frame + 1, lines.length)
  const done = shown === lines.length
  return (
    <div className={cn("drop-shadow-[0_1px_1px_rgb(15_15_25/0.06)] drop-shadow-[0_14px_24px_rgb(15_15_25/0.08)]", className)}>
      <div className="relative bg-white px-6 pt-7 pb-10 md:px-8" style={TORN_EDGE}>
        <div className="text-center">
          <p className="font-mono text-xs font-medium uppercase tracking-[0.2em] text-foreground">{title}</p>
          <p className="mt-1.5 text-xs text-muted-foreground">One new section, with a figure</p>
        </div>

        <div className="my-5 border-t border-dashed border-[rgb(15_15_25/0.18)]" />

        <ol className="space-y-3">
          {lines.map((line, index) => (
            <li key={line.text} className="landing-step flex items-baseline gap-3 text-sm" data-on={index < shown || undefined}>
              <span className="w-5 shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground/70">{String(index + 1).padStart(2, "0")}</span>
              <span
                className={cn(
                  "min-w-0",
                  line.kind === "error"
                    ? "text-foreground underline decoration-wavy decoration-brand decoration-[1.5px] underline-offset-[5px]"
                    : line.kind === "ok"
                      ? "font-medium text-foreground"
                      : "text-foreground/75",
                )}
              >
                {line.text}
              </span>
              <span className="mb-1 min-w-4 flex-1 border-b border-dotted border-[rgb(15_15_25/0.2)]" aria-hidden />
              <span className={cn("shrink-0 font-mono text-[11px]", line.kind === "error" ? "text-brand" : "text-muted-foreground")}>{line.tag}</span>
            </li>
          ))}
        </ol>

        <div className="my-5 border-t border-dashed border-[rgb(15_15_25/0.18)]" />

        <p className="flex items-baseline justify-between font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">
          Total
          <span className="text-foreground">
            <span className="font-display text-3xl normal-case tracking-normal tabular-nums">{shown}</span> turns
          </span>
        </p>

        {stamp && (
          <p
            className="landing-stamp pointer-events-none absolute right-6 bottom-16 rotate-[-9deg] rounded-md border-2 border-brand px-3 py-1.5 font-mono text-xs font-semibold uppercase tracking-[0.18em] text-brand mix-blend-multiply"
            data-on={done || undefined}
            aria-hidden={!done}
          >
            {stamp}
          </p>
        )}
      </div>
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
        <div ref={ref} className="mx-auto grid max-w-4xl items-start gap-8 md:grid-cols-2 md:gap-10" aria-label="The same edit made in LaTeX or Word and in Underleaf, step by step">
          <Receipt title="LaTeX or Word" lines={LATEX} frame={frame} className="md:rotate-[-1.2deg]" />
          <Receipt title="Underleaf" lines={UNDERLEAF} frame={frame} stamp="Half the turns" className="md:mt-10 md:rotate-[0.8deg]" />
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
