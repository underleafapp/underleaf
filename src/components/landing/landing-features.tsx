import type { ReactNode } from "react"
import { ArrowsLeftRightIcon, CloudIcon, LaptopIcon } from "@phosphor-icons/react"
import { SectionHeading } from "@/components/landing/section-heading"
import { Caret, TextLines } from "@/components/landing/landing-art"
import { SketchBorder } from "@/components/landing/doodles"
import { DoodleAvatar } from "@/components/landing/doodle-avatar"
import { cn } from "@/lib/utils"

function LiveArt() {
  return (
    <div className="space-y-3 rounded-xl border border-border/60 bg-background p-4 text-[12px] leading-relaxed text-foreground/80 shadow-sm">
      <div className="flex items-center gap-2 pb-1">
        <div className="flex -space-x-2">
          {["Maya", "Codex", "Jun"].map((name) => (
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
      <p>
        and the constant improves with more rounds
        <Caret name="Codex" className="ml-0.5" colorClassName="bg-violet-500" />
      </p>
    </div>
  )
}

function HistoryArt() {
  const bars = [30, 52, 40, 74, 60, 88, 46, 70, 95, 64, 80, 58]
  return (
    <div className="rounded-xl border border-border/60 bg-background p-4 shadow-sm">
      <div className="flex h-16 items-end gap-1.5" aria-hidden>
        {bars.map((height, index) => (
          <div
            key={index}
            className={cn("flex-1 rounded-sm", index === 8 ? "bg-foreground" : "bg-foreground/15")}
            style={{ height: `${height}%` }}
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
    <div className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-background p-4 shadow-sm">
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
    title: "Local files, or the cloud",
    description: "The CLI works on local files offline, with no account. Sign in to sync cloud documents and collaborate, and copy between the two with push and pull.",
    art: LocalCloudArt,
  },
  {
    title: "Checks that catch it first",
    description: "Broken references, unknown citations and math that won’t typeset are flagged on the exact block, in the editor and for agents.",
    art: () => (
      <div className="space-y-2 rounded-xl border border-border/60 bg-background p-4 text-[11px] shadow-sm">
        {[
          { tone: "bg-red-500", text: "@fig:noise has no target" },
          { tone: "bg-amber-500", text: "[@ailon] not in bibliography" },
          { tone: "bg-emerald-500", text: "18 equations typeset" },
        ].map((item) => (
          <p key={item.text} className="flex items-center gap-2 font-mono text-muted-foreground">
            <span className={cn("size-1.5 rounded-full", item.tone)} />
            {item.text}
          </p>
        ))}
      </div>
    ),
    className: "md:col-span-2",
  },
]

export function LandingFeatures() {
  return (
    <section className="w-full max-w-5xl mx-auto">
      <SectionHeading
        title="A workspace that keeps up with you"
        description="The details that make a writing tool dependable when the document, and the team, gets serious."
      />

      <div className="mt-10 md:mt-14 grid grid-cols-1 md:grid-cols-3 gap-4">
        {FEATURES.map((feature) => (
          <article key={feature.title} className={cn("relative isolate flex flex-col gap-5 p-6 md:p-7 text-foreground/70", feature.className)}>
            <SketchBorder fillClassName="fill-muted/40" radius={18} />
            <feature.art />
            <div className="space-y-2">
              <h3 className="font-display text-lg font-medium text-foreground">{feature.title}</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">{feature.description}</p>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
