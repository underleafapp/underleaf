import { useRef } from "react"
import { CheckIcon, PlugsConnectedIcon, QuotesIcon, XIcon } from "@phosphor-icons/react"
import { landingPaperCard } from "@/components/landing/landing-card"
import { SectionHeading } from "@/components/landing/section-heading"
import { cn } from "@/lib/utils"
import { Reveal, useLoop } from "@/components/landing/motion"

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

/** What an agent goes through to change a document, in LaTeX or Word and in Underleaf. */
const COMPARISON = [
  { other: "Writes code: LaTeX, or scripts that edit Word’s XML", underleaf: "Writes plain Markdown" },
  { other: "Compiles or converts the file to see if it worked", underleaf: "Hears about problems as it writes" },
  { other: "Looks at page images to check the layout", underleaf: "Is told when something runs off the page" },
  { other: "Spends steps on fonts, spacing and alignment", underleaf: "Looks polished by default" },
  { other: "Every extra step uses up your plan", underleaf: "Fewer steps, so it costs you less" },
]

function Comparison() {
  return (
    <div className="grid flex-1 grid-cols-2 gap-x-5 text-[13px]">
      <p className="pb-3 text-xs font-medium text-muted-foreground">LaTeX or Word</p>
      <p className="pb-3 text-xs font-medium text-foreground">Underleaf</p>
      {COMPARISON.map((row) => (
        <div key={row.other} className="contents">
          <p className="flex gap-2 border-t border-dashed border-[rgb(15_15_25/0.12)] py-2.5 text-muted-foreground">
            <XIcon className="mt-0.5 size-3.5 shrink-0 text-red-500" weight="bold" />
            {row.other}
          </p>
          <p className="flex gap-2 border-t border-dashed border-[rgb(15_15_25/0.12)] py-2.5 text-foreground/85">
            <CheckIcon className="mt-0.5 size-3.5 shrink-0 text-emerald-600" weight="bold" />
            {row.underleaf}
          </p>
        </div>
      ))}
    </div>
  )
}

/** The checker at work: an agent writes, a missing figure is caught, the agent adds it. */
const CHECK_LOG = [
  { kind: "call", text: "Edited the document", detail: "Method, 6 paragraphs" },
  { kind: "error", text: "Figure 3 is mentioned but missing", detail: "page 4" },
  { kind: "call", text: "Added Figure 3", detail: "Cost as noise grows" },
  { kind: "ok", text: "Everything checks out", detail: "ready to share" },
] as const

function CheckLoop() {
  const ref = useRef<HTMLDivElement>(null)
  // Frames 0-3 add a line each; 4-6 hold the finished log before it starts over
  const frame = useLoop(ref, CHECK_LOG.length + 3, 1100)
  return (
    <div ref={ref} className="flex flex-1 flex-col justify-center space-y-3 rounded-xl bg-[#f4f4f5] px-5 py-6 text-[13px]" aria-label="Your agent writes a section, notices a missing figure and adds it">
      {CHECK_LOG.map((line, index) => (
        <p key={index} className="landing-step flex items-center gap-2.5" data-on={index <= frame || undefined}>
          <span
            className={cn(
              "flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white",
              line.kind === "call" && "bg-foreground/25",
              line.kind === "error" && "bg-red-500",
              line.kind === "ok" && "bg-emerald-500",
            )}
            aria-hidden
          >
            {line.kind === "error" ? "!" : line.kind === "ok" ? "✓" : "›"}
          </span>
          <span className={cn(line.kind === "error" ? "text-red-600" : line.kind === "ok" ? "text-emerald-700" : "text-foreground/85")}>{line.text}</span>
          <span className="text-muted-foreground">{line.detail}</span>
        </p>
      ))}
    </div>
  )
}

export function AiAgent() {
  return (
    <section id="ai" className="w-full max-w-5xl mx-auto scroll-mt-24">
      <SectionHeading
        title="Faster and cheaper than LaTeX or Word"
        description="To edit LaTeX or Word, your agent writes code, then renders the file to see what happened. In Underleaf it writes plain Markdown and is told what to fix."
      />

      <div className="mt-10 md:mt-14 grid grid-cols-1 gap-4 md:grid-cols-5">
        <Reveal className={cn(landingPaperCard, "flex flex-col p-6 md:col-span-3 md:p-7")}>
          <Comparison />
        </Reveal>
        <Reveal delay={120} className={cn(landingPaperCard, "flex flex-col gap-5 p-6 md:col-span-2 md:p-7")}>
          <CheckLoop />
          <div className="space-y-2">
            <h3 className="font-display text-lg font-medium text-foreground">Mistakes caught before you see them</h3>
            <p className="text-sm leading-relaxed text-muted-foreground">
              A missing figure, a source that doesn’t exist, a page limit gone over: your agent is told right away and fixes it.
            </p>
          </div>
        </Reveal>
        {AGENT_POINTS.map((point, index) => (
          <Reveal key={point.title} delay={120 * (index + 1)} className={cn(landingPaperCard, "flex gap-3.5 p-5", index === 0 ? "md:col-span-3" : "md:col-span-2")}>
            <point.icon className="mt-0.5 size-5 shrink-0 text-foreground/70" weight="regular" />
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-foreground">{point.title}</h3>
              <p className="text-xs leading-relaxed text-muted-foreground">{point.description}</p>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  )
}
