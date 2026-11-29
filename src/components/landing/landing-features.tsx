import { landingPaperCard } from "@/components/landing/landing-card"
import { useRef, type CSSProperties, type ReactNode } from "react"
import { SectionHeading } from "@/components/landing/section-heading"
import { Caret, TextLines } from "@/components/landing/landing-art"
import { StyleDemo } from "@/components/landing/style-demo/style-demo"
import { Reveal, useLoop } from "@/components/landing/motion"
import { DoodleAvatar } from "@/components/landing/doodle-avatar"
import { cn } from "@/lib/utils"

function LiveArt() {
  return (
    <div className="space-y-3 rounded-xl border border-border/60 bg-background p-4 text-[12px] leading-relaxed text-foreground/80 shadow-sm">
      <div className="flex items-center gap-2 pb-1">
        <div className="flex -space-x-2">
          {["You", "Agent"].map((name) => (
            <DoodleAvatar key={name} name={name} className="size-8 rounded-full bg-background" ring={false} />
          ))}
        </div>
        <span className="text-[11px] text-muted-foreground">Writing now</span>
      </div>
      <p>
        Our results hold for any noise below one half
        <Caret name="You" className="ml-0.5" colorClassName="bg-sky-500" />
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

/** Markdown on the left turns into the finished page on the right. */
function MarkdownArt() {
  return (
    <div className="grid grid-cols-2 gap-3 rounded-xl bg-[#f4f4f5] p-4 text-[12px] leading-relaxed">
      <div className="space-y-1 rounded-lg bg-[#1d1d1f] px-3.5 py-3 font-mono text-[11px] text-white/80">
        <p><span className="text-[#f0a46e]">##</span> Results</p>
        <p>Cost grows as <span className="text-[#f0a46e]">**</span>log n<span className="text-[#f0a46e]">**</span>.</p>
        <p><span className="text-[#f0a46e]">-</span> Three runs per size</p>
        <p><span className="text-[#f0a46e]">-</span> Noise up to <span className="text-[#f0a46e]">$</span>p = 0.4<span className="text-[#f0a46e]">$</span></p>
      </div>
      <div className="space-y-1 rounded-lg bg-white px-3.5 py-3 text-foreground/85 ring-1 ring-[rgb(15_15_25/0.08)]">
        <p className="font-display text-[14px] font-medium text-foreground">2 Results</p>
        <p>Cost grows as <strong>log n</strong>.</p>
        <ul className="list-disc space-y-0.5 pl-4">
          <li>Three runs per size</li>
          <li>Noise up to <span className="font-serif italic">p</span> = 0.4</li>
        </ul>
      </div>
    </div>
  )
}

const FEATURES: Array<{ title: string; description: string; art: () => ReactNode; className?: string }> = [
  {
    title: "Write alongside your agent",
    description: "Watch its edits land on the page as it makes them, and keep typing while it works.",
    art: LiveArt,
    className: "md:col-span-2",
  },
  {
    title: "Version history",
    description: "Every change, yours or your agent’s, is saved. Go back to any version in one click.",
    art: HistoryArt,
  },
  {
    title: "The page you write on is the page you print",
    description: "No compile button. The PDF matches what you see.",
    art: StyleDemo,
  },
  {
    title: "Edit in Markdown, next to your agent",
    description: "Type Markdown and it becomes the finished page as you go, or paste it in. Your agent writes the same Markdown, so you can both work on the same text.",
    art: MarkdownArt,
    className: "md:col-span-2",
  },
]

export function LandingFeatures() {
  return (
    <section id="together" className="w-full max-w-5xl mx-auto scroll-mt-24">
      <SectionHeading
        title="Edit it yourself, any time"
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
