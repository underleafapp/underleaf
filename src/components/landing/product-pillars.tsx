import {
  FileTextIcon,
  RulerIcon,
  TerminalWindowIcon,
  UsersThreeIcon,
} from "@phosphor-icons/react"
import { SectionHeading } from "@/components/landing/section-heading"
import { SketchBorder } from "@/components/landing/doodles"

const PILLARS = [
  {
    icon: FileTextIcon,
    eyebrow: "Compose",
    title: "A canvas that thinks in documents",
    description: "Sections, equations, theorems, figures, tables, citations and diagrams are real blocks with numbering and cross-references, not a pile of text boxes.",
  },
  {
    icon: TerminalWindowIcon,
    eyebrow: "Delegate",
    title: "Agent-native, not LaTeX",
    description: "Claude Code and Codex write in the same blocks you edit, through the Underleaf CLI or MCP. Less to write than LaTeX, and every write comes back checked.",
  },
  {
    icon: RulerIcon,
    eyebrow: "Polish",
    title: "Typesetting without the setup",
    description: "Article, conference and thesis layouts with LaTeX-quality output, rendered in your browser or offline on your machine.",
  },
  {
    icon: UsersThreeIcon,
    eyebrow: "Together",
    title: "Live, and never lost",
    description: "Edit with teammates and agents in real time, then step back through version history and restore any snapshot.",
  },
]

export function ProductPillars() {
  return (
    <section className="w-full max-w-5xl mx-auto" aria-labelledby="product-pillars-heading">
      <SectionHeading
        title="More than an export button"
        description="Underleaf gives the whole document its own workspace, for you, your teammates and your agents, from the first rough section to the version you submit."
      />
      <div id="product-pillars-heading" className="sr-only">Underleaf product pillars</div>
      <div className="mt-10 md:mt-14 grid grid-cols-1 sm:grid-cols-2 gap-4 md:gap-5">
        {PILLARS.map((pillar) => (
          <article key={pillar.title} className="group relative isolate p-6 md:p-7 text-foreground/70 transition-transform hover:-rotate-[0.6deg]">
            <SketchBorder fillClassName="fill-muted/40" radius={18} />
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
