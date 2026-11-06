import { landingPaperCard } from "@/components/landing/landing-card"
import { SectionHeading } from "@/components/landing/section-heading"
import { PageThumb } from "@/components/landing/landing-art"

const TEMPLATES = [
  { variant: "article", name: "Article", detail: "One column, 11pt, normal margins" },
  { variant: "conference", name: "Conference paper", detail: "Two columns, numbered sections, spanning front matter" },
  { variant: "thesis", name: "Thesis", detail: "Wide margins, numbered headings, chapters on new pages" },
  { variant: "blank", name: "Start from scratch", detail: "A blank canvas, or a file you import" },
] as const

export function TemplatesShowcase() {
  return (
    <section id="templates" className="w-full max-w-5xl mx-auto" aria-labelledby="templates-heading">
      <SectionHeading
        title="Start with structure, not a blank page"
        description="Switch layouts at any time from document settings. Your content, numbering and references come with you."
      />
      <div className="mt-10 md:mt-14 grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        {TEMPLATES.map((template) => (
          <article key={template.name} className={`${landingPaperCard} group transition-transform hover:-translate-y-0.5`}>
            <div className="rounded-t-[18px] bg-[#f6f2e9] px-6 pt-6 pb-0 sm:px-8 sm:pt-8 [mask-image:linear-gradient(to_bottom,black_75%,transparent)] h-40 sm:h-48 overflow-hidden">
              <PageThumb variant={template.variant} />
            </div>
            <div className="p-4 sm:p-5">
              <h3 className="text-sm font-semibold text-foreground">{template.name}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{template.detail}</p>
            </div>
          </article>
        ))}
      </div>
      <div id="templates-heading" className="sr-only">Underleaf templates</div>
    </section>
  )
}
