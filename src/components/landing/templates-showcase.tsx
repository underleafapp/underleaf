import { landingPaperCard } from "@/components/landing/landing-card"
import { SectionHeading } from "@/components/landing/section-heading"
import { PageThumb } from "@/components/landing/landing-art"
import { Reveal } from "@/components/landing/motion"
import { ImportExport } from "@/components/landing/import-export"

const TEMPLATES = [
  { variant: "article", name: "Article", detail: "One column, 11pt, normal margins" },
  { variant: "conference", name: "Conference paper", detail: "Two columns, numbered sections, spanning front matter" },
  { variant: "thesis", name: "Thesis", detail: "Wide margins, numbered headings, chapters on new pages" },
  { variant: "blank", name: "Start from scratch", detail: "A blank canvas, or a file you import" },
] as const

export function TemplatesShowcase() {
  return (
    <section id="templates" className="w-full max-w-5xl mx-auto scroll-mt-24" aria-labelledby="templates-heading">
      <SectionHeading
        title="Start from a template, or the file you have"
        description="Pick a layout and switch it any time; your content, numbering and references come with you. Or bring in what you already wrote."
      />
      <div className="mt-10 md:mt-14 grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        {TEMPLATES.map((template, index) => (
          <Reveal as="article" key={template.name} delay={index * 90} className={`${landingPaperCard} group`}>
            <div className="rounded-t-[18px] bg-[#f4f4f5] px-6 pt-6 pb-0 sm:px-8 sm:pt-8 [mask-image:linear-gradient(to_bottom,black_75%,transparent)] h-40 sm:h-48 overflow-hidden">
              <div className="transition-transform duration-500 ease-out group-hover:-translate-y-2 group-hover:-rotate-1">
                <PageThumb variant={template.variant} />
              </div>
            </div>
            <div className="p-4 sm:p-5">
              <h3 className="text-sm font-semibold text-foreground">{template.name}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{template.detail}</p>
            </div>
          </Reveal>
        ))}
      </div>
      <ImportExport />
      <div id="templates-heading" className="sr-only">Underleaf templates</div>
    </section>
  )
}
