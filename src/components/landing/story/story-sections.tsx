import { useRef, type CSSProperties, type ReactNode } from "react"
import { CheckIcon, SpinnerGapIcon } from "@phosphor-icons/react"
import { Reveal, useLoop } from "@/components/landing/motion"
import { HeroDemo } from "@/components/landing/hero-demo/hero-demo"
import { StartCta } from "@/components/landing/start-cta"
import { cn } from "@/lib/utils"
import { ResultsPage, TensorPage, TheoryPage } from "./paper"
import "./story.css"

/** One chapter of the tour: a small label, a very large line, a quiet sentence, then the picture. */
function Chapter({ id, label, title, children, picture, className }: { id?: string; label: string; title: ReactNode; children: ReactNode; picture?: ReactNode; className?: string }) {
  return (
    <section id={id} className={cn("story-chapter w-full flex flex-col items-center text-center", className)}>
      <Reveal as="p" className="text-sm md:text-base font-medium uppercase tracking-[0.22em] text-[#d96a2b]">{label}</Reveal>
      <Reveal as="h2" delay={120} className="mt-6 md:mt-8 font-display font-normal text-balance text-foreground text-[clamp(2.75rem,8vw,7rem)] leading-[1.02] tracking-[-0.02em]">
        {title}
      </Reveal>
      <Reveal as="div" delay={260} className="mt-8 md:mt-10 max-w-3xl text-xl md:text-3xl leading-snug text-muted-foreground text-balance">
        {children}
      </Reveal>
      {picture && <div className="w-full mt-20 md:mt-32">{picture}</div>}
    </section>
  )
}

/** The accent a headline leans on: the sunrise, through the words. */
function Glow({ children }: { children: ReactNode }) {
  return <span className="story-glow">{children}</span>
}

function Caption({ children }: { children: ReactNode }) {
  return <p className="mt-6 text-sm md:text-base text-muted-foreground">{children}</p>
}

/** The same page on screen and as a PDF. */
function MatchPicture() {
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
function GalleryPicture() {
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

const AGENTS = ["Claude", "Codex", "Antigravity"] as const

/** The first-run step: each agent is installed, then signed in, one after another. */
function OnboardingPicture() {
  const ref = useRef<HTMLDivElement>(null)
  const frame = useLoop(ref, 8, 1100)
  return (
    <div ref={ref} className="story-card mx-auto w-full max-w-xl text-left">
      <p className="font-display text-2xl md:text-3xl">Bring your own AI</p>
      <p className="mt-1.5 text-base text-muted-foreground">Underleaf sets up the ones you choose.</p>
      <ul className="mt-6 divide-y divide-[rgb(15_15_25/0.08)]">
        {AGENTS.map((name, index) => {
          const done = frame >= index * 2 + 3 || frame >= 7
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
function TerminalPicture() {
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

/** A strip of saved versions; the one you want is lit. */
function HistoryPicture() {
  const bars = [30, 52, 40, 74, 60, 88, 46, 70, 95, 64, 80, 58]
  return (
    <div className="story-card mx-auto w-full max-w-xl text-left">
      <div className="flex h-32 items-end gap-2" aria-hidden>
        {bars.map((height, index) => (
          <div
            key={index}
            className={cn("landing-bar flex-1 rounded-md", index === 8 ? "bg-[#d96a2b]" : "bg-foreground/12")}
            style={{ height: `${height}%`, "--bar-delay": `${200 + index * 90}ms` } as CSSProperties}
          />
        ))}
      </div>
      <div className="mt-6 flex items-center justify-between text-base">
        <span className="text-muted-foreground">Tuesday, 2:14 pm</span>
        <span className="rounded-full bg-foreground px-4 py-1.5 font-medium text-background">Restore</span>
      </div>
    </div>
  )
}

/** The whole tour, in order. */
export function LandingStory() {
  return (
    <div className="w-full">
      <Chapter
        label="One page"
        title={<>What you see is what <Glow>you print</Glow>.</>}
        picture={<MatchPicture />}
      >
        The page in front of you is laid out as it is typed, the way it will print. There is no compile button and no surprise in the PDF.
      </Chapter>

      <Chapter
        label="Made for it"
        title={<>Everything you’d draw, <Glow>drawn</Glow>.</>}
        picture={<GalleryPicture />}
      >
        Diagrams, equations, charts, tables, callouts. Write them, or ask for them, and they arrive typeset.
      </Chapter>

      <Chapter
        label="Your AI"
        title={<>Bring the AI <Glow>you already use</Glow>.</>}
        picture={
          <div className="space-y-24 md:space-y-40">
            <OnboardingPicture />
            <div className="mx-auto w-full max-w-[1000px]">
              <Reveal role="region" aria-label="Underleaf editor demo: watch your agent add a section, or click to try the tabs, the page and the agent yourself">
                <HeroDemo />
              </Reveal>
              <Caption>Ask for a section. Watch it land on the page.</Caption>
            </div>
          </div>
        }
      >
        Underleaf works with Claude, Codex and Antigravity. The first time you open it, it installs them and signs you in.
      </Chapter>

      <Chapter
        label="Even when it’s closed"
        title={<>It doesn’t even need <Glow>the app</Glow>.</>}
        picture={<TerminalPicture />}
      >
        Claude and Codex can use Underleaf on their own, from your terminal. The document is waiting for you when you open it.
      </Chapter>

      <Chapter
        label="Peace of mind"
        title={<>Nothing is ever <Glow>lost</Glow>.</>}
        picture={<HistoryPicture />}
      >
        Every change, yours or your agent’s, is kept. Go back to any version in a click.
      </Chapter>

      <Chapter
        label="Yours"
        title={<>Free. Private. <Glow>Yours</Glow>.</>}
        className="story-last"
      >
        Your documents are files on your Mac. No account, nothing uploaded.
        <span className="mt-12 block"><StartCta fullWidth /></span>
      </Chapter>
    </div>
  )
}
