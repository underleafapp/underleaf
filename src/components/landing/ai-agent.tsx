import { useRef } from "react"
import { EyeIcon, PlugsConnectedIcon, QuotesIcon } from "@phosphor-icons/react"
import { landingPaperCard } from "@/components/landing/landing-card"
import { SectionHeading } from "@/components/landing/section-heading"
import { cn } from "@/lib/utils"
import { InstallPrompt } from "@/components/landing/install-prompt"
import { Reveal, useLoop } from "@/components/landing/motion"

const AGENT_POINTS = [
  {
    icon: PlugsConnectedIcon,
    title: "The agent you already pay for",
    description: "Pick Claude Code or Codex in the side panel. It runs on your own computer and your own plan, with nothing else to sign up for.",
  },
  {
    icon: EyeIcon,
    title: "Watch it write",
    description: "Every edit shows up on the page as it happens, and each one is kept in history so you can undo it.",
  },
  {
    icon: QuotesIcon,
    title: "Quick help on any sentence",
    description: "Select any text to rewrite, shorten or fix grammar, or turn a sentence into a table, chart or diagram. Keep only what you like.",
  },
]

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
        title="Your agent drafts. You don’t clean up."
        description="Ask from the side panel for a section, a figure or a whole first draft. It lands on the page formatted, numbered and ready for you to edit."
      />

      <div className="mt-10 md:mt-14 grid grid-cols-1 gap-4 md:grid-cols-5">
        <Reveal className={cn(landingPaperCard, "flex flex-col gap-5 p-6 md:col-span-3 md:p-7")}>
          <CheckLoop />
          <div className="space-y-2">
            <h3 className="font-display text-lg font-medium text-foreground">Mistakes caught before you see them</h3>
            <p className="text-sm leading-relaxed text-muted-foreground">
              If your agent cites a source that doesn’t exist, points to a missing figure or runs past the page limit, it hears about it right away and fixes it. You never open a broken PDF.
            </p>
          </div>
        </Reveal>
        <div className="grid gap-4 md:col-span-2">
          {AGENT_POINTS.map((point, index) => (
            <Reveal key={point.title} delay={120 * (index + 1)} className={cn(landingPaperCard, "flex gap-3.5 p-5")}>
              <point.icon className="mt-0.5 size-5 shrink-0 text-foreground/70" weight="regular" />
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-foreground">{point.title}</h3>
                <p className="text-xs leading-relaxed text-muted-foreground">{point.description}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>

      <InstallPrompt />
    </section>
  )
}
