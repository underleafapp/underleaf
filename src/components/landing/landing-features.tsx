import { landingPaperCard } from "@/components/landing/landing-card"
import { useRef, type CSSProperties, type ReactNode } from "react"
import { WifiSlashIcon } from "@phosphor-icons/react"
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

/** The home screen `underleaf` opens: the documents in this folder. */
function LocalArt() {
  const docs = ["Thesis draft", "Lab report 4", "Grant proposal"]
  return (
    <div className="relative overflow-hidden rounded-xl bg-[#f4f4f5] px-4 pt-4 sm:px-5 sm:pt-5">
      <div className="relative z-10 -mb-2.5 ml-auto mr-3 flex w-max items-center gap-1.5 rounded-lg bg-[#1d1d1f] px-3 py-1.5 font-mono text-[11px] text-white/90 shadow-lg">
        <span className="text-[#f0a46e]">$</span> underleaf
      </div>
      <div className="rounded-t-lg bg-white px-4 pt-3.5 pb-0 ring-1 ring-[rgb(15_15_25/0.08)] [mask-image:linear-gradient(to_bottom,black_70%,transparent)]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-title text-[15px] text-foreground">Your documents</p>
            <p className="font-mono text-[10px] text-muted-foreground">~/papers</p>
          </div>
          <span className="mt-3 inline-flex items-center gap-1 rounded-md bg-[#d96a2b] px-2 py-1 text-[10px] font-medium text-white">+ New document</span>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2.5 pb-3">
          {docs.map((name, index) => (
            <div key={name} className="landing-line min-w-0" style={{ "--line-delay": `${200 + index * 120}ms` } as CSSProperties}>
              <div className="rounded-md bg-[#f4f4f5] px-2.5 pt-2.5">
                <div className="space-y-1 rounded-t-sm bg-white px-2 pt-2 pb-3 shadow-sm">
                  <div className="h-1.5 w-3/4 rounded-full bg-foreground/60" />
                  <TextLines widths={[100, 90, 96, 70]} tone="paper" />
                </div>
              </div>
              <p className="mt-1.5 truncate text-[10.5px] font-medium text-foreground">{name}</p>
              <p className="flex items-center gap-1 text-[9.5px] text-muted-foreground"><WifiSlashIcon className="size-2.5" /> On this computer</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

const FEATURES: Array<{ title: string; description: string; art: () => ReactNode; className?: string }> = [
  {
    title: "Write alongside your agent",
    description: "Your agent edits the file you have open. Watch every change land on the page as it happens, and keep typing while it works.",
    art: LiveArt,
    className: "md:col-span-2",
  },
  {
    title: "Version history",
    description: "Every change, yours or your agent’s, is saved as a version. Go back to any of them in one click.",
    art: HistoryArt,
  },
  {
    title: "The page you write on is the page you print",
    description: "Pick a style, paper, margins and columns in one panel. No compile button: the PDF matches what you see.",
    art: StyleDemo,
  },
  {
    title: "Your files, on your computer",
    description: "Type underleaf in a terminal and your documents open in the browser. They are files in a folder you choose: no account, no uploads, and it works offline.",
    art: LocalArt,
    className: "md:col-span-2",
  },
]

export function LandingFeatures() {
  return (
    <section id="together" className="w-full max-w-5xl mx-auto scroll-mt-24">
      <SectionHeading
        title="Write with your agent, roll back anything"
        description="You and your agent in one document, the finished page in front of you, and every version kept."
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
