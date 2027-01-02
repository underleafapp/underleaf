import { useRef, type CSSProperties } from "react"
import { Caret, TextLines } from "@/components/landing/landing-art"
import { useLoop } from "@/components/landing/motion"
import { DoodleAvatar } from "@/components/landing/doodle-avatar"
import { cn } from "@/lib/utils"

/** The pictures beside the "Edit it yourself" steps. */

export function LiveArt() {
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
        The northern station recorded fewer outages after the upgrade
        <Caret name="You" className="ml-0.5" colorClassName="bg-sky-500" />
      </p>
      <TextLines widths={[100, 88]} />
      <AgentTyping />
    </div>
  )
}

const AGENT_LINE = "and peak recovery time fell by a third across winter".split(" ")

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

export function HistoryArt() {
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
export function MarkdownArt() {
  return (
    <div className="grid grid-cols-2 gap-3 rounded-xl bg-[#f4f4f5] p-4 text-[12px] leading-relaxed">
      <div className="space-y-1 rounded-lg bg-[#1d1d1f] px-3.5 py-3 font-mono text-[11px] text-white/80">
        <p><span className="text-[#f0a46e]">##</span> Summary</p>
        <p>Savings hit <span className="text-[#f0a46e]">**</span>24%<span className="text-[#f0a46e]">**</span> this year.</p>
        <p><span className="text-[#f0a46e]">-</span> Solar output up</p>
        <p><span className="text-[#f0a46e]">-</span> Payback in <span className="text-[#f0a46e]">$</span>t = 4.2<span className="text-[#f0a46e]">$</span> yrs</p>
      </div>
      <div className="space-y-1 rounded-lg bg-white px-3.5 py-3 text-foreground/85 ring-1 ring-[rgb(15_15_25/0.08)]">
        <p className="font-display text-[14px] font-medium text-foreground">2 Summary</p>
        <p>Savings hit <strong>24%</strong> this year.</p>
        <ul className="list-disc space-y-0.5 pl-4">
          <li>Solar output up</li>
          <li>Payback in <span className="font-serif italic">t</span> = 4.2 yrs</li>
        </ul>
      </div>
    </div>
  )
}
