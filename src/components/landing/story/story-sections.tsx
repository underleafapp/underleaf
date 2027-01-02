import { useRef, type ReactNode } from "react"
import { CheckIcon, SpinnerGapIcon } from "@underleaf/document-export/product-icons"
import { Reveal, useLoop } from "@/components/landing/motion"
import { cn } from "@/lib/utils"
import { BriefPage, ResultsPage, TensorPage, TheoryPage } from "./paper"
import "./story.css"

function Caption({ children }: { children: ReactNode }) {
  return <p className="mt-6 text-sm md:text-base text-muted-foreground">{children}</p>
}

/** The same page on screen and as a PDF. */
export function MatchPicture() {
  return (
    <div className="mx-auto grid max-w-5xl items-center gap-10 md:grid-cols-[1fr_auto_1fr] md:gap-14">
      <Reveal className="mx-auto w-full max-w-[420px]">
        <BriefPage />
        <Caption>On your screen</Caption>
      </Reveal>
      <Reveal className="font-display text-6xl md:text-8xl text-foreground/25" aria-label="is">=</Reveal>
      <Reveal className="mx-auto w-full max-w-[420px]">
        <BriefPage />
        <Caption>As a PDF</Caption>
      </Reveal>
    </div>
  )
}

/** Three pages of what the app makes. The middle one stands higher. */
export function GalleryPicture() {
  const items: Array<{ page: ReactNode; caption: string; lift: string }> = [
    { page: <TensorPage />, caption: "Diagrams and figures", lift: "md:mt-24" },
    { page: <TheoryPage />, caption: "Equations, citations and callouts", lift: "" },
    { page: <ResultsPage />, caption: "Charts and tables", lift: "md:mt-40" },
  ]
  return (
    <div className="mx-auto grid max-w-6xl gap-14 md:grid-cols-3 md:gap-8 lg:gap-12">
      {items.map((item) => (
        <Reveal key={item.caption} className={cn("mx-auto w-full max-w-[400px]", item.lift)}>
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
    <div ref={ref} className="story-card w-full max-w-[420px] text-left">
      <p className="font-display text-xl text-foreground md:text-2xl">Bring your own AI</p>
      <p className="mt-1 text-sm text-muted-foreground">Underleaf sets up the ones you choose.</p>
      <ul className="mt-4 divide-y divide-[rgb(15_15_25/0.06)]">
        {AGENTS.map((name, index) => {
          const done = frame >= index * 2 + 3 || frame >= 9
          const working = !done && frame >= index * 2 + 1
          return (
            <li key={name} className="flex items-center justify-between py-2.5 text-[15px]">
              <span className="font-medium text-foreground/90">{name}</span>
              <span className={cn("flex items-center gap-1.5 text-sm transition-colors duration-500", done ? "text-foreground" : "text-muted-foreground")}>
                {done ? <><CheckIcon className="size-4 text-[#2f8f5b]" strokeWidth={2.3} /> Ready</> : working ? <><SpinnerGapIcon className="size-4 animate-spin" /> {frame % 2 === 1 ? "Installing" : "Signing in"}</> : "Waiting"}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
