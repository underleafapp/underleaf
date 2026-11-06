import { CheckCircleIcon, EyeIcon, PlugsConnectedIcon, QuotesIcon } from "@phosphor-icons/react"
import { landingFeatureCardVariants } from "@/components/landing/landing-card"
import { SectionHeading } from "@/components/landing/section-heading"
import { cn } from "@/lib/utils"
import { Doodle, Scrawl, SketchBorder } from "@/components/landing/doodles"

const AGENT_POINTS = [
  {
    icon: PlugsConnectedIcon,
    title: "One command to connect",
    description: "underleaf connect claude (or codex) registers the MCP server and a skill. Your agent can then create, read, edit, render and import documents.",
  },
  {
    icon: CheckCircleIcon,
    title: "Checked on every write",
    description: "Broken references, unknown citations and math that won’t typeset come back on the exact block, so agents fix them without squinting at PDFs.",
  },
  {
    icon: EyeIcon,
    title: "Watch it write",
    description: "Open a local file in the editor with underleaf open, or keep a PDF fresh with render --watch. No need to use the full app to follow along.",
  },
  {
    icon: QuotesIcon,
    title: "Inline AI when you want it",
    description: "Highlight text to rewrite, summarize or fix grammar, and review every change as a diff.",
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

function CodePanel({ label, caption, code, emphasis }: { label: string; caption: string; code: string; emphasis?: boolean }) {
  return (
    <div className={cn("relative isolate flex flex-col text-left", emphasis ? "text-foreground" : "text-foreground/45")}>
      <SketchBorder fillClassName={emphasis ? "fill-[oklch(0.985_0.012_95)] dark:fill-[oklch(0.2_0.01_95)]" : "fill-muted/40"} radius={18} />
      <div className="flex items-baseline justify-between px-5 pt-4 text-[11px] font-medium">
        <span className={emphasis ? "text-foreground" : "text-muted-foreground"}>{label}</span>
        <Scrawl className={cn("text-xl", emphasis ? "text-foreground/70" : "text-muted-foreground")}>{caption}</Scrawl>
      </div>
      <pre className={cn("flex-1 overflow-x-auto px-5 py-4 font-mono text-[11px] leading-[1.75]", emphasis ? "text-foreground/85" : "text-muted-foreground")}>
        <code>{code}</code>
      </pre>
    </div>
  )
}

export function AiAgent() {
  return (
    <section id="ai" className="w-full max-w-5xl mx-auto">
      <SectionHeading
        title="Built for the agent you already use"
        description="Agents read and write Underleaf in a compact Markdown dialect that maps to real blocks. Less to write than LaTeX, nothing to compile by hand, and the same numbering you see in the PDF."
      />

      <div className="mt-10 md:mt-14 grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-5" aria-label="The same section written in LaTeX and in Underleaf Markdown">
        <CodePanel label="LaTeX" caption="what agents usually write" code={LATEX} />
        <div className="relative">
          <CodePanel label="Underleaf Markdown" caption="what they write here" code={UNDERLEAF} emphasis />
          <div className="pointer-events-none absolute -bottom-10 right-6 hidden items-center gap-1 text-foreground/60 md:flex" aria-hidden>
            <Doodle kind="arrow" className="h-10 w-16 -scale-x-100 rotate-[200deg]" />
            <Scrawl className="text-2xl">same PDF, way less fuss</Scrawl>
          </div>
        </div>
      </div>

      <div className="mt-10 md:mt-16 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {AGENT_POINTS.map((point) => (
          <div key={point.title} className={landingFeatureCardVariants()}>
            <point.icon className="size-5 text-primary" weight="regular" />
            <h3 className="text-base font-semibold text-foreground">{point.title}</h3>
            <p className="text-xs text-muted-foreground leading-relaxed">{point.description}</p>
          </div>
        ))}
      </div>
    </section>
  )
}
