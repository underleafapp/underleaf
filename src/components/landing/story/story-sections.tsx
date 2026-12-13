import { useRef, type ReactNode } from "react"
import { CheckIcon, SpinnerGapIcon } from "@phosphor-icons/react"
import { Reveal, useLoop } from "@/components/landing/motion"
import { cn } from "@/lib/utils"
import { ResultsPage, TensorPage, TheoryPage } from "./paper"
import "./story.css"

function Caption({ children }: { children: ReactNode }) {
  return <p className="mt-6 text-sm md:text-base text-muted-foreground">{children}</p>
}

/** The same page on screen and as a PDF. */
export function MatchPicture() {
  return (
    <div className="mx-auto grid max-w-5xl items-center gap-10 md:grid-cols-[1fr_auto_1fr] md:gap-14">
      <Reveal className="mx-auto w-full max-w-[420px]">
        <ResultsPage />
        <Caption>On your screen</Caption>
      </Reveal>
      <Reveal delay={250} className="font-display text-6xl md:text-8xl text-foreground/25" aria-label="is">=</Reveal>
      <Reveal delay={400} className="mx-auto w-full max-w-[420px]">
        <ResultsPage />
        <Caption>As a PDF</Caption>
      </Reveal>
    </div>
  )
}

/** Three pages of what the app makes. The middle one stands higher. */
export function GalleryPicture() {
  const items: Array<{ page: ReactNode; caption: string; lift: string }> = [
    { page: <TensorPage />, caption: "Diagrams and figures", lift: "md:mt-24" },
    { page: <TheoryPage />, caption: "Equations, theorems and callouts", lift: "" },
    { page: <ResultsPage />, caption: "Charts and tables", lift: "md:mt-40" },
  ]
  return (
    <div className="mx-auto grid max-w-6xl gap-14 md:grid-cols-3 md:gap-8 lg:gap-12">
      {items.map((item, index) => (
        <Reveal key={item.caption} delay={index * 160} className={cn("mx-auto w-full max-w-[400px]", item.lift)}>
          {item.page}
          <Caption>{item.caption}</Caption>
        </Reveal>
      ))}
    </div>
  )
}

const AGENTS = ["Claude", "Codex", "Antigravity", "OpenCode"] as const

/** The first-run step: each agent is installed, then signed in, one after another. */
export function OnboardingPicture() {
  const ref = useRef<HTMLDivElement>(null)
  const frame = useLoop(ref, 10, 1100)
  return (
    <div ref={ref} className="story-card mx-auto w-full max-w-xl text-left">
      <p className="font-display text-2xl md:text-3xl">Bring your own AI</p>
      <p className="mt-1.5 text-base text-muted-foreground">Underleaf sets up the ones you choose.</p>
      <ul className="mt-6 divide-y divide-[rgb(15_15_25/0.08)]">
        {AGENTS.map((name, index) => {
          const done = frame >= index * 2 + 3 || frame >= 9
          const working = !done && frame >= index * 2 + 1
          return (
            <li key={name} className="flex items-center justify-between py-4 text-lg">
              <span className="font-medium">{name}</span>
              <span className={cn("flex items-center gap-2 text-base transition-colors duration-500", done ? "text-foreground" : "text-muted-foreground")}>
                {done ? <><CheckIcon className="size-5 text-[#2f8f5b]" weight="bold" /> Ready</> : working ? <><SpinnerGapIcon className="size-5 animate-spin" /> {frame % 2 === 1 ? "Installing" : "Signing in"}</> : "Waiting"}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

const TERMINAL: ReadonlyArray<{ text: string; kind: "prompt" | "ok" | "quiet" }> = [
  { text: "Write up this week's lab results in Underleaf", kind: "prompt" },
  { text: "Created Lab results.underleaf", kind: "ok" },
  { text: "Added three sections and a chart", kind: "ok" },
  { text: "Underleaf isn't open. It didn't need to be.", kind: "quiet" },
]

/** An agent working in a terminal, the app nowhere on screen. */
export function TerminalPicture() {
  const ref = useRef<HTMLDivElement>(null)
  const frame = useLoop(ref, TERMINAL.length + 4, 1400)
  return (
    <div ref={ref} className="story-terminal mx-auto w-full max-w-3xl text-left">
      <div className="flex gap-2 px-5 pt-4" aria-hidden>
        <i className="size-3 rounded-full bg-[#ff5f57]" /><i className="size-3 rounded-full bg-[#febc2e]" /><i className="size-3 rounded-full bg-[#28c840]" />
      </div>
      <div className="space-y-4 px-6 pt-6 pb-9 font-mono text-[15px] md:text-lg leading-relaxed">
        {TERMINAL.map((line, index) => (
          <p key={line.text} className="landing-step" data-on={index <= frame || undefined}>
            {line.kind === "prompt" && <><span className="text-[#f0a46e]">&gt; </span><span className="text-white">{line.text}</span></>}
            {line.kind === "ok" && <><span className="text-[#5fd08a]">✓ </span><span className="text-white/80">{line.text}</span></>}
            {line.kind === "quiet" && <span className="text-white/45">{line.text}</span>}
          </p>
        ))}
      </div>
    </div>
  )
}
