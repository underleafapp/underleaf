import { landingPaperCard } from "@/components/landing/landing-card"
import { useRef, type CSSProperties, type ReactNode } from "react"
import { ArrowsLeftRightIcon, CloudIcon, LaptopIcon } from "@phosphor-icons/react"
import { SectionHeading } from "@/components/landing/section-heading"
import { Caret, LineChartArt, TextLines } from "@/components/landing/landing-art"
import { Reveal, useLoop } from "@/components/landing/motion"
import { DoodleAvatar } from "@/components/landing/doodle-avatar"
import { cn } from "@/lib/utils"

function LiveArt() {
  return (
    <div className="space-y-3 rounded-xl border border-border/60 bg-background p-4 text-[12px] leading-relaxed text-foreground/80 shadow-sm">
      <div className="flex items-center gap-2 pb-1">
        <div className="flex -space-x-2">
          {["Maya", "Agent", "Jun"].map((name) => (
            <DoodleAvatar key={name} name={name} className="size-8 rounded-full bg-background" ring={false} />
          ))}
        </div>
        <span className="text-[11px] text-muted-foreground">3 here now</span>
      </div>
      <p>
        Our results hold for any noise below one half
        <Caret name="Maya" className="ml-0.5" colorClassName="bg-sky-500" />
      </p>
      <TextLines widths={[100, 88]} />
      <AgentTyping />
    </div>
  )
}

const AGENT_LINE = "and the constant improves with more rounds".split(" ")

/** The agent's line types itself word by word, holds, then starts again. */
function AgentTyping() {
  const ref = useRef<HTMLParagraphElement>(null)
  const frame = useLoop(ref, AGENT_LINE.length + 8, 220)
  const words = Math.min(frame + 1, AGENT_LINE.length)
  return (
    <p ref={ref} className="min-h-[1.6em]">
      {AGENT_LINE.slice(0, words).join(" ")}
      <Caret name="Agent" className="ml-0.5" colorClassName="bg-violet-500" />
    </p>
  )
}

function HistoryArt() {
  const bars = [30, 52, 40, 74, 60, 88, 46, 70, 95, 64, 80, 58]
  return (
    <div className="rounded-xl bg-[#f4f4f5] p-4">
      <div className="flex h-16 items-end gap-1.5" aria-hidden>
        {bars.map((height, index) => (
          <div
            key={index}
            className={cn("landing-bar flex-1 rounded-sm", index === 8 ? "bg-foreground" : "bg-foreground/15")}
            style={{ height: `${height}%`, "--bar-delay": `${200 + index * 60}ms` } as CSSProperties}
          />
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between text-[11px]">
        <span className="text-muted-foreground">Snapshot · Tue 2:14 pm</span>
        <span className="rounded-md bg-foreground px-2 py-0.5 font-medium text-background">Restore</span>
      </div>
    </div>
  )
}

function LocalCloudArt() {
  return (
    <div className="flex items-center justify-between gap-2 rounded-xl bg-[#f4f4f5] p-4">
      <div className="flex flex-col items-center gap-1.5 text-center">
        <LaptopIcon className="size-8 text-foreground/70" weight="duotone" />
        <span className="font-mono text-[10px] text-muted-foreground">report.underleaf</span>
      </div>
      <div className="flex flex-col items-center gap-1 font-mono text-[10px] text-muted-foreground">
        <span>push</span>
        <ArrowsLeftRightIcon className="size-4 text-foreground/60" />
        <span>pull</span>
      </div>
      <div className="flex flex-col items-center gap-1.5 text-center">
        <CloudIcon className="size-8 text-foreground/70" weight="duotone" />
        <span className="text-[10px] text-muted-foreground">Your account</span>
      </div>
    </div>
  )
}

function PreviewArt() {
  return (
    <div className="grid grid-cols-2 gap-3 rounded-xl bg-[#f4f4f5] p-4">
      <div className="space-y-1.5 rounded-lg bg-white p-2.5 ring-1 ring-[rgb(15_15_25/0.08)]">
        {[["H2", "2 Method"], ["¶", ""], ["∑", "Equation"], ["▤", "Figure 2"]].map(([tag, label], index) => (
          <div key={index} className="landing-line flex items-center gap-1.5 rounded-md bg-[#f4f4f5] px-1.5 py-1" style={{ "--line-delay": `${200 + index * 120}ms` } as CSSProperties}>
            <span className="w-3 text-center font-mono text-[8px] text-muted-foreground">{tag}</span>
            {label ? <span className="text-[9px] font-medium text-foreground/80">{label}</span> : <TextLines widths={[90]} className="flex-1" />}
          </div>
        ))}
      </div>
      <div className="rounded-sm bg-white p-2.5 shadow-md ring-1 ring-black/5">
        <p className="text-[7px] font-semibold text-neutral-800">2 Method</p>
        <TextLines widths={[100, 92, 96]} tone="paper" className="mt-1" />
        <p className="py-1 text-center font-serif text-[7px] text-neutral-800">(1 − 2p)² n log n</p>
        <LineChartArt className="h-8 w-full text-neutral-800" />
        <TextLines widths={[100, 70]} tone="paper" className="mt-1" />
      </div>
    </div>
  )
}

const FEATURES: Array<{ title: string; description: string; art: () => ReactNode; className?: string }> = [
  {
    title: "Live co-editing",
    description: "Teammates and agents edit the same document at once. Agent writes land in the open editor as they happen.",
    art: LiveArt,
    className: "md:col-span-2",
  },
  {
    title: "Version history",
    description: "Snapshots are taken as you work. Browse any of them and restore in one click.",
    art: HistoryArt,
  },
  {
    title: "Live, typeset preview",
    description: "The finished page updates as you or your agent work, in the browser or with render --watch from the CLI.",
    art: PreviewArt,
  },
  {
    title: "Local files, or the cloud",
    description: "The CLI works on local files offline, with no account. Sign in to sync cloud documents and collaborate, and copy between the two with push and pull.",
    art: LocalCloudArt,
    className: "md:col-span-2",
  },
]

export function LandingFeatures() {
  return (
    <section id="together" className="w-full max-w-5xl mx-auto scroll-mt-24">
      <SectionHeading
        title="Write together, roll back anything"
        description="Teammates and agents in the same document, a page that typesets as you go, and every version kept."
      />

      <div className="mt-10 md:mt-14 grid grid-cols-1 md:grid-cols-3 gap-4">
        {FEATURES.map((feature, index) => (
          <Reveal as="article" key={feature.title} delay={(index % 2) * 120} className={cn(landingPaperCard, "flex flex-col gap-5 p-6 md:p-7", feature.className)}>
            <feature.art />
            <div className="space-y-2">
              <h3 className="font-display text-lg font-medium text-foreground">{feature.title}</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">{feature.description}</p>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  )
}
