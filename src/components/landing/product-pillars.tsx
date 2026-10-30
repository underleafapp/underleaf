import {
  FileTextIcon,
  LightningIcon,
  RulerIcon,
  SparkleIcon,
} from "@phosphor-icons/react"
import { SectionHeading } from "@/components/landing/section-heading"

const PILLARS = [
  {
    icon: FileTextIcon,
    eyebrow: "Compose",
    title: "A canvas that thinks in documents",
    description: "Build with real sections, code, equations, tables, diagrams, callouts, and images—not a pile of text boxes.",
  },
  {
    icon: SparkleIcon,
    eyebrow: "Improve",
    title: "Bring your own agent",
    description: "Let Claude Code or Codex draft sections, cite papers and fix references through the CLI or MCP, or rewrite a passage with inline AI.",
  },
  {
    icon: RulerIcon,
    eyebrow: "Polish",
    title: "Typesetting without the setup",
    description: "Get the consistency of LaTeX-quality output with a visual workflow and no markup language to learn.",
  },
  {
    icon: LightningIcon,
    eyebrow: "Move fast",
    title: "Drafts that stay in motion",
    description: "Autosave to the cloud, revisit versions, start from templates, and keep momentum from first idea to final file.",
  },
]

export function ProductPillars() {
  return (
    <section className="w-full max-w-5xl mx-auto" aria-labelledby="product-pillars-heading">
      <SectionHeading
        title="More than an export button"
        description="Underleaf gives the whole document its own workspace—from the first rough section to the version you submit."
      />
      <div id="product-pillars-heading" className="sr-only">Underleaf product pillars</div>
      <div className="mt-10 md:mt-14 grid grid-cols-1 sm:grid-cols-2 gap-4 md:gap-5">
        {PILLARS.map((pillar) => (
          <article key={pillar.title} className="group rounded-2xl border border-border/50 bg-muted/30 p-6 md:p-7 transition-colors hover:bg-muted/60">
            <pillar.icon className="size-6 text-primary" weight="regular" />
            <p className="mt-6 text-[11px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">{pillar.eyebrow}</p>
            <h3 className="mt-2 font-display text-xl font-medium text-foreground">{pillar.title}</h3>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{pillar.description}</p>
          </article>
        ))}
      </div>
    </section>
  )
}
