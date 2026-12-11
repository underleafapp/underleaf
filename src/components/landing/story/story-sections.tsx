import { useRef, type ReactNode } from "react"
import { CheckIcon, SpinnerGapIcon } from "@phosphor-icons/react"
import { Reveal, useLoop } from "@/components/landing/motion"
import { StartCta } from "@/components/landing/start-cta"
import { cn } from "@/lib/utils"
import { ResultsPage, TensorPage, TheoryPage } from "./paper"
import "./story.css"

/** One chapter of the tour: a very large line, a quiet sentence, then the picture. */
function Chapter({ title, children, picture, className }: { title: ReactNode; children: ReactNode; picture?: ReactNode; className?: string }) {
  return (
    <section className={cn("story-chapter w-full flex flex-col items-center text-center", className)}>
      <Reveal as="h2" className="font-display font-normal text-balance text-foreground text-[clamp(2.75rem,7vw,6.5rem)] leading-[1.02] tracking-[-0.02em]">
        {title}
      </Reveal>
      <Reveal as="div" delay={160} className="mt-6 md:mt-8 max-w-2xl text-xl md:text-2xl leading-snug text-muted-foreground text-balance">
        {children}
      </Reveal>
      {picture && <div className="w-full mt-16 md:mt-24">{picture}</div>}
    </section>
  )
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

const FACTS: ReadonlyArray<{ figure: string; line: string }> = [
  { figure: "50 MB", line: "About the size of the whole app, on Mac, Windows or Linux." },
  { figure: "4 ms", line: "To lay out the page after a keystroke." },
  { figure: "Rust", line: "From the file on disk to the PDF." },
]

/** Three plain figures, set like a spec sheet. */
function FactsPicture() {
  return (
    <div className="mx-auto grid max-w-5xl gap-12 border-t border-[rgb(15_15_25/0.1)] pt-12 md:grid-cols-3 md:gap-10">
      {FACTS.map((fact, index) => (
        <Reveal key={fact.figure} delay={index * 140} className="text-center">
          <p className="whitespace-nowrap font-display text-5xl md:text-6xl text-foreground">{fact.figure}</p>
          <p className="mt-3 text-lg text-muted-foreground text-balance">{fact.line}</p>
        </Reveal>
      ))}
    </div>
  )
}

export function ChapterPrint() {
  return (
    <Chapter title="It looks finished from the first line." picture={<MatchPicture />}>
      Every page is laid out as it’s typed, exactly as it will print. No compile step, no surprises in the PDF.
    </Chapter>
  )
}

export function ChapterFast() {
  return (
    <Chapter title="Small, fast, and written in Rust." picture={<FactsPicture />}>
      A light download that lays out your page faster than you can type.
    </Chapter>
  )
}

export function ChapterMade() {
  return (
    <Chapter title="Equations, figures and citations, handled." picture={<GalleryPicture />}>
      Numbered, cross-referenced and set like a journal page, whether you write them or your AI does.
    </Chapter>
  )
}

export function ChapterAi() {
  return (
    <Chapter title="Use the AI you already pay for." picture={<OnboardingPicture />}>
      Claude, Codex or Antigravity. Underleaf installs and signs in the ones you pick when you first open it.
    </Chapter>
  )
}

export function ChapterClosed() {
  return (
    <Chapter title="Or ask from your terminal." picture={<TerminalPicture />}>
      Claude and Codex can write Underleaf documents without the app open. The document is waiting when you are.
    </Chapter>
  )
}

export function ChapterYours() {
  return (
    <Chapter title="Free. Private. Yours." className="story-last">
      Your documents are files on your computer. No account, and nothing is uploaded.
      <span className="mt-12 block"><StartCta fullWidth /></span>
    </Chapter>
  )
}
