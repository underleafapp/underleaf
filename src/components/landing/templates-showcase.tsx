import { BookIcon, CodeSimpleIcon, FileTextIcon, NotePencilIcon } from "@phosphor-icons/react"
import { SectionHeading } from "@/components/landing/section-heading"

const TEMPLATES = [
  { icon: NotePencilIcon, name: "Lab report", detail: "Methodology, results, figures" },
  { icon: BookIcon, name: "Academic paper", detail: "Cover, sections, equations" },
  { icon: CodeSimpleIcon, name: "Technical report", detail: "Code, diagrams, documentation" },
  { icon: FileTextIcon, name: "Start from scratch", detail: "A blank canvas, your way" },
]

export function TemplatesShowcase() {
  return (
    <section id="templates" className="w-full max-w-5xl mx-auto" aria-labelledby="templates-heading">
      <SectionHeading
        title="Start with structure, not a blank page"
        description="Choose a starting point, make it yours, and save the patterns you use again."
      />
      <div className="mt-10 md:mt-14 grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        {TEMPLATES.map((template, index) => (
          <article key={template.name} className="relative min-h-44 overflow-hidden rounded-2xl border border-border/60 bg-card p-5 shadow-sm transition-all hover:-translate-y-1 hover:shadow-lg">
            <div className="absolute right-4 top-4 font-pixel text-xs text-muted-foreground/50">0{index + 1}</div>
            <template.icon className="size-6 text-primary" weight="regular" />
            <h3 className="mt-10 text-sm font-semibold text-foreground">{template.name}</h3>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{template.detail}</p>
          </article>
        ))}
      </div>
      <div id="templates-heading" className="sr-only">Underleaf templates</div>
    </section>
  )
}
