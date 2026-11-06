import { useRef, type CSSProperties } from "react"
import { EyeIcon, PlugsConnectedIcon, QuotesIcon } from "@phosphor-icons/react"
import { landingPaperCard } from "@/components/landing/landing-card"
import { SectionHeading } from "@/components/landing/section-heading"
import { cn } from "@/lib/utils"
import { Doodle, Scrawl } from "@/components/landing/doodles"
import { InstallPrompt } from "@/components/landing/install-prompt"
import { Reveal, useLoop } from "@/components/landing/motion"

const AGENT_POINTS = [
  {
    icon: PlugsConnectedIcon,
    title: "Set up in one paste",
    description: "Paste one prompt into your agent and it installs everything it needs to start writing for you.",
  },
  {
    icon: EyeIcon,
    title: "Watch it write",
    description: "See the document come together page by page while your agent works.",
  },
  {
    icon: QuotesIcon,
    title: "Quick help on any sentence",
    description: "Select text to rewrite, shorten or fix grammar, and keep only the changes you like.",
  },
]

const LATEX = String.raw`\section{Method}\label{sec:method}
We follow \cite{ailon08} and bound
\begin{equation}\label{eq:cost}
  \mathbb{E}[C] = O(n \log n)
\end{equation}
as shown in Figure~\ref{fig:noise}.
\begin{figure}[t]
  \centering
  \includegraphics[width=.8\linewidth]{noise}
  \caption{Cost as noise grows.}
  \label{fig:noise}
\end{figure}`

const UNDERLEAF = String.raw`## Method {#method}

We follow [@ailon08] and bound

$$
\mathbb{E}[C] = O(n \log n)
$$ {#cost}

as shown in @noise.

![Cost as noise grows.](noise.png) {#noise}`

function CodePanel({ label, caption, code, emphasis, pace }: { label: string; caption: string; code: string; emphasis?: boolean; pace: number }) {
  return (
    <Reveal className={cn("flex h-full flex-col text-left", emphasis ? landingPaperCard : "rounded-[18px] bg-[rgb(15_15_25/0.04)]")}>
      <div className="flex items-baseline justify-between px-5 pt-4 text-[11px] font-medium">
        <span className={emphasis ? "text-foreground" : "text-muted-foreground"}>{label}</span>
        <Scrawl className={cn("text-xl", emphasis ? "text-foreground/70" : "text-muted-foreground")}>{caption}</Scrawl>
      </div>
      <pre className={cn("flex-1 overflow-x-auto px-5 py-4 font-mono text-[11px] leading-[1.75]", emphasis ? "text-foreground/85" : "text-muted-foreground")}>
        <code>
          {code.split("\n").map((line, index) => (
            <span key={index} className="landing-line block min-h-[1.75em]" style={{ "--line-delay": `${300 + index * pace}ms` } as CSSProperties}>
              {line}
            </span>
          ))}
        </code>
      </pre>
    </Reveal>
  )
}

/** The checker at work: an agent writes, a broken reference comes back on its block, the agent fixes it. */
const CHECK_LOG = [
  { kind: "call", text: "underleaf_apply insertMarkdown", detail: "+ 6 blocks" },
  { kind: "error", text: "@fig:noise has no target", detail: "block 14" },
  { kind: "call", text: "underleaf_apply addFigure", detail: "{#fig:noise}" },
  { kind: "ok", text: "check passed", detail: "ready to share" },
] as const

function CheckLoop() {
  const ref = useRef<HTMLDivElement>(null)
  // Frames 0-3 add a line each; 4-6 hold the finished log before it starts over
  const frame = useLoop(ref, CHECK_LOG.length + 3, 1100)
  return (
    <div ref={ref} className="flex flex-1 flex-col justify-center space-y-3 rounded-xl bg-[#f4f4f5] px-5 py-6 font-mono text-[12px]" aria-label="An agent's write fails a reference check, then passes after the fix">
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
        description="Ask for a section, a figure or a whole first draft. Your agent writes less and gets it right more often than with LaTeX, so you spend your time on ideas, not fixing formatting."
      />

      <div className="mt-10 md:mt-14 grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-5" aria-label="The same section written in LaTeX and in Underleaf Markdown">
        <CodePanel label="LaTeX" caption="what agents usually write" code={LATEX} pace={110} />
        <div className="relative">
          <CodePanel label="Underleaf Markdown" caption="what they write here" code={UNDERLEAF} pace={70} emphasis />
          <div className="pointer-events-none absolute -bottom-10 right-6 hidden items-center gap-1 text-foreground/60 md:flex" aria-hidden>
            <Doodle kind="arrow" delay={900} className="h-10 w-16 -scale-x-100 rotate-[200deg]" />
            <Scrawl className="text-2xl">same PDF, way less fuss</Scrawl>
          </div>
        </div>
      </div>

      <div className="mt-14 md:mt-20 grid grid-cols-1 gap-4 md:grid-cols-5">
        <Reveal className={cn(landingPaperCard, "flex flex-col gap-5 p-6 md:col-span-3 md:p-7")}>
          <CheckLoop />
          <div className="space-y-2">
            <h3 className="font-display text-lg font-medium text-foreground">Mistakes caught before you see them</h3>
            <p className="text-sm leading-relaxed text-muted-foreground">
              If your agent cites a source that doesn’t exist or points to a missing figure, it hears about it right away and fixes it. You never open a broken PDF.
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
