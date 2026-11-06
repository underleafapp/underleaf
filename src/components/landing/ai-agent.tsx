import { CheckCircleIcon, EyeIcon, PlugsConnectedIcon, QuotesIcon } from "@phosphor-icons/react"
import { landingFeatureCardVariants } from "@/components/landing/landing-card"
import { SectionHeading } from "@/components/landing/section-heading"
import { cn } from "@/lib/utils"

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
    <div className={cn("flex flex-col overflow-hidden rounded-2xl border text-left", emphasis ? "border-foreground/20 bg-[oklch(0.17_0_0)] shadow-2xl shadow-foreground/15" : "border-border/60 bg-muted/40")}>
      <div className={cn("flex items-center justify-between border-b px-4 py-2.5 text-[11px] font-medium", emphasis ? "border-white/10 text-white/80" : "border-border/60 text-muted-foreground")}>
        <span>{label}</span>
        <span className={emphasis ? "text-white/45" : "text-muted-foreground/70"}>{caption}</span>
      </div>
      <pre className={cn("flex-1 overflow-x-auto px-4 py-4 font-mono text-[11px] leading-[1.75]", emphasis ? "text-white/85" : "text-muted-foreground")}>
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
        <CodePanel label="Underleaf Markdown" caption="what they write here" code={UNDERLEAF} emphasis />
      </div>

      <div className="mt-6 md:mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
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
