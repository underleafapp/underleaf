import type { ReactNode } from "react"
import { ArrowCounterClockwiseIcon, CheckCircleIcon, FileDocIcon, FilePdfIcon } from "@phosphor-icons/react"
import { SectionHeading } from "@/components/landing/section-heading"
import { LineChartArt, PageThumb, TextLines } from "@/components/landing/landing-art"
import { SketchBorder } from "@/components/landing/doodles"

function ArtStart() {
  return (
    <div className="relative h-full w-full">
      <div className="absolute left-1/2 top-5 w-[42%] -translate-x-[85%] -rotate-6 opacity-70"><PageThumb variant="thesis" /></div>
      <div className="absolute left-1/2 top-3 w-[44%] -translate-x-[15%] rotate-3"><PageThumb variant="conference" /></div>
      <div className="absolute bottom-4 left-4 flex flex-col gap-1.5">
        {[{ icon: FileDocIcon, label: "thesis-draft.docx" }, { icon: FilePdfIcon, label: "notes.pdf" }].map((file) => (
          <span key={file.label} className="flex items-center gap-1.5 rounded-md border border-border/70 bg-background/95 px-2 py-1 text-[10px] font-medium text-foreground shadow-sm">
            <file.icon className="size-3.5 text-muted-foreground" />
            {file.label}
          </span>
        ))}
      </div>
    </div>
  )
}

function ArtAgent() {
  return (
    <div className="flex h-full w-full flex-col justify-center gap-2 p-4 font-mono text-[10px] leading-relaxed">
      <div className="relative isolate px-3 py-2.5 text-foreground">
        <SketchBorder fillClassName="fill-[oklch(0.985_0.012_95)] dark:fill-[oklch(0.2_0.01_95)]" radius={10} />
        <p className="text-muted-foreground">› claude</p>
        <p>Draft §2 from my notes and cite refs.bib.</p>
      </div>
      <div className="ml-4 rounded-lg border border-border/70 bg-background px-3 py-2 text-muted-foreground shadow-sm">
        <p><span className="text-foreground">underleaf_apply</span> insertMarkdown</p>
        <p>+ 6 blocks · 2 citations · 1 equation</p>
        <p className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400"><CheckCircleIcon className="size-3" weight="fill" /> document check passed</p>
      </div>
    </div>
  )
}

function ArtPreview() {
  return (
    <div className="grid h-full w-full grid-cols-2 gap-3 p-4">
      <div className="space-y-1.5 rounded-lg border border-border/70 bg-background p-2.5 shadow-sm">
        {[["H2", "2 Method"], ["¶", ""], ["∑", "Equation"], ["▤", "Figure 2"]].map(([tag, label], index) => (
          <div key={index} className="flex items-center gap-1.5 rounded-md bg-muted/60 px-1.5 py-1">
            <span className="w-3 text-center font-mono text-[8px] text-muted-foreground">{tag}</span>
            {label ? <span className="text-[9px] font-medium text-foreground/80">{label}</span> : <TextLines widths={[90]} className="flex-1" />}
          </div>
        ))}
      </div>
      <div className="rounded-sm bg-white p-2.5 shadow-md ring-1 ring-black/5 dark:bg-[oklch(0.95_0_0)]">
        <p className="text-[7px] font-semibold text-neutral-800">2 Method</p>
        <TextLines widths={[100, 92, 96]} tone="paper" className="mt-1" />
        <p className="py-1 text-center font-serif text-[7px] text-neutral-800">(1 − 2p)² n log n</p>
        <LineChartArt className="h-8 w-full text-neutral-800" />
        <TextLines widths={[100, 70]} tone="paper" className="mt-1" />
      </div>
    </div>
  )
}

function ArtHistory() {
  const versions = [
    { time: "4:02 pm", label: "Claude · Results", current: true },
    { time: "3:40 pm", label: "You · Abstract" },
    { time: "2:14 pm", label: "Before rewrite", restore: true },
    { time: "11:08 am", label: "Imported notes.pdf" },
  ]
  return (
    <div className="flex h-full w-full flex-col justify-center p-4">
      <ol className="relative space-y-2 border-l border-border pl-4">
        {versions.map((version) => (
          <li key={version.time} className="relative">
            <span className={`absolute -left-[21px] top-1.5 size-2.5 rounded-full ring-2 ring-background ${version.current ? "bg-foreground" : "bg-foreground/25"}`} />
            <div className={`flex items-center justify-between gap-2 rounded-md px-2 py-1 ${version.restore ? "bg-background shadow-sm ring-1 ring-border/70" : ""}`}>
              <div>
                <p className="text-[10px] font-medium text-foreground">{version.label}</p>
                <p className="text-[9px] text-muted-foreground">{version.time}</p>
              </div>
              {version.restore && (
                <span className="flex items-center gap-1 rounded bg-foreground px-1.5 py-0.5 text-[9px] font-medium text-background">
                  <ArrowCounterClockwiseIcon className="size-2.5" weight="bold" /> Restore
                </span>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}

const STEPS: Array<{ art: () => ReactNode; label: string; description: string }> = [
  {
    art: ArtStart,
    label: "Start from a template or a file",
    description: "Pick an article, conference or thesis layout, or import the DOCX, PDF or Markdown you already have.",
  },
  {
    art: ArtAgent,
    label: "Write it, or let your agent",
    description: "Type on the canvas, or ask Claude Code or Codex. They write native blocks, and every write is checked.",
  },
  {
    art: ArtPreview,
    label: "Watch it typeset live",
    description: "The finished page updates as you or your agent work, in the browser or with render --watch from the CLI.",
  },
  {
    art: ArtHistory,
    label: "Publish, or roll back",
    description: "Export to PDF, DOCX, Markdown or HTML. Every snapshot stays in version history, ready to restore.",
  },
]

export function HowItWorks() {
  return (
    <section id="how-it-works" className="w-full max-w-5xl mx-auto">
      <SectionHeading
        title="From rough idea to finished work"
        description="One document, whether you are typing, your agent is writing, or both at once."
      />

      <div className="mt-12 md:mt-16 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {STEPS.map((step, index) => (
          <article key={step.label} className="group relative isolate flex flex-col text-foreground/70">
            <SketchBorder fillClassName="fill-muted/40" radius={18} />
            <div className="relative m-1.5 h-48 overflow-hidden rounded-[14px] bg-[radial-gradient(circle_at_1px_1px,color-mix(in_srgb,var(--foreground)_9%,transparent)_1px,transparent_0)] [background-size:14px_14px]">
              <step.art />
            </div>
            <div className="space-y-2 p-5 pt-3">
              <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">0{index + 1}</p>
              <h3 className="font-display text-base md:text-lg font-medium text-foreground">{step.label}</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">{step.description}</p>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
