import { useRef, useState } from "react"
import { SectionTitle } from "@/components/landing/landing-card"
import { TemplatePage, type TemplateVariant } from "@/components/landing/template-page"
import { Reveal, useLoop } from "@/components/landing/motion"
import { cn } from "@/lib/utils"

const TEMPLATES: ReadonlyArray<{ variant: TemplateVariant; name: string; detail: string }> = [
  { variant: "article", name: "Article", detail: "One column, 11pt, normal margins" },
  { variant: "conference", name: "Conference paper", detail: "Two columns, numbered sections, spanning front matter" },
  { variant: "thesis", name: "Thesis", detail: "Wide margins, numbered headings, chapters on new pages" },
]

/**
 * One page that re-lays itself as each template is picked. It steps through
 * the templates on its own until someone points at one.
 */
export function TemplatesShowcase() {
  const ref = useRef<HTMLDivElement>(null)
  const frame = useLoop(ref, TEMPLATES.length, 2600)
  const [picked, setPicked] = useState<number | null>(null)
  const current = picked ?? frame

  return (
    <section id="templates" className="w-full scroll-mt-28" aria-labelledby="templates-heading">
      <SectionTitle id="templates-heading" title="Start from a template.">
        Switch layouts any time. Your writing follows.
      </SectionTitle>

      <div ref={ref} className="mt-10 grid items-center gap-10 rounded-[24px] bg-white p-6 shadow-[0_0_0_1px_rgb(15_15_25/0.06),0_1px_2px_rgb(15_15_25/0.04)] md:mt-14 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-16 md:p-12">
        <div className="order-2 md:order-1" role="tablist" aria-label="Templates">
          {TEMPLATES.map((template, index) => (
            <button
              key={template.variant}
              type="button"
              role="tab"
              aria-selected={current === index}
              onMouseEnter={() => setPicked(index)}
              onFocus={() => setPicked(index)}
              onClick={() => setPicked(index)}
              className="group block w-full border-t border-[rgb(15_15_25/0.1)] py-5 text-left last:border-b dark:border-white/10"
            >
              <span className="flex items-baseline justify-between gap-4">
                <span className={cn("font-display text-2xl md:text-3xl transition-colors duration-300", current === index ? "text-foreground" : "text-foreground/35 group-hover:text-foreground/60")}>
                  {template.name}
                </span>
                <span className={cn("h-px flex-1 max-w-16 bg-[#d96a2b] transition-opacity duration-300", current === index ? "opacity-100" : "opacity-0")} aria-hidden />
              </span>
              <span className={cn("mt-1 block text-sm text-muted-foreground transition-opacity duration-300", current === index ? "opacity-100" : "opacity-60")}>{template.detail}</span>
            </button>
          ))}
          <p className="mt-5 text-sm text-muted-foreground">More in the app, from lab reports to project proposals. Or start from a blank page.</p>
        </div>

        <Reveal className="order-1 mx-auto w-full max-w-[400px] rounded-[18px] md:order-2">
          <TemplatePage variant={TEMPLATES[current]!.variant} />
        </Reveal>
      </div>
    </section>
  )
}
