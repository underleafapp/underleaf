import { ArrowRightIcon, PlusIcon } from "@phosphor-icons/react"

import type { TemplateDefinition } from "@/types/template"
import { cn } from "@/lib/utils"

/** Little page sketches so each starter reads as a document, not a button. */
function PageSketch({ template }: { template: TemplateDefinition }) {
  if (template.id === "blank") {
    return (
      <div className="flex h-full items-center justify-center">
        <PlusIcon className="size-5 text-muted-foreground/70 transition-transform duration-200 group-hover:scale-110 group-hover:text-foreground" />
      </div>
    )
  }
  const centeredTitle = template.category === "academic" || template.category === "report"
  return (
    <div className="flex h-full flex-col gap-[5px] px-3 pt-3.5">
      <span className={cn("h-[5px] rounded-full bg-foreground/25", centeredTitle ? "mx-auto w-3/5" : "w-1/2")} />
      {centeredTitle && <span className="mx-auto mb-1 h-[3px] w-2/5 rounded-full bg-foreground/10" />}
      <span className="mt-1 h-[3px] w-1/3 rounded-full bg-foreground/20" />
      <span className="h-[3px] w-full rounded-full bg-foreground/10" />
      <span className="h-[3px] w-11/12 rounded-full bg-foreground/10" />
      {template.category === "technical"
        ? <span className="my-0.5 h-4 w-full rounded-[3px] bg-foreground/[0.06]" />
        : <span className="h-[3px] w-4/5 rounded-full bg-foreground/10" />}
      <span className="mt-1 h-[3px] w-1/4 rounded-full bg-foreground/20" />
      <span className="h-[3px] w-full rounded-full bg-foreground/10" />
      <span className="h-[3px] w-2/3 rounded-full bg-foreground/10" />
    </div>
  )
}

export interface HomeStartRowProps {
  templates: TemplateDefinition[]
  onUseTemplate: (template: TemplateDefinition) => void
  onBrowseTemplates: () => void
}

/** "Start a new document": blank plus the built-in starters, one click each. */
export function HomeStartRow({ templates, onUseTemplate, onBrowseTemplates }: HomeStartRowProps) {
  return (
    <section aria-label="Start a new document" className="mb-10">
      <h2 className="mb-3 text-sm text-muted-foreground">Start a new document</h2>
      <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-2 scrollbar-none">
        {templates.map((template) => (
          <button
            type="button"
            key={template.id}
            onClick={() => onUseTemplate(template)}
            title={template.description}
            className="group w-[112px] shrink-0 text-left focus:outline-none"
          >
            <div className="aspect-[3/4] w-full overflow-hidden rounded-lg border border-border/70 bg-card shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-all duration-200 group-hover:-translate-y-0.5 group-hover:border-foreground/25 group-hover:shadow-md group-focus-visible:ring-2 group-focus-visible:ring-ring/40">
              <PageSketch template={template} />
            </div>
            <div className="mt-2 truncate text-xs font-medium text-foreground/85">{template.id === "blank" ? "Blank" : template.name}</div>
          </button>
        ))}
        <button
          type="button"
          onClick={onBrowseTemplates}
          className="group w-[112px] shrink-0 text-left focus:outline-none"
        >
          <div className="flex aspect-[3/4] w-full flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-border/80 text-muted-foreground transition-colors duration-200 group-hover:border-foreground/30 group-hover:text-foreground group-focus-visible:ring-2 group-focus-visible:ring-ring/40">
            <ArrowRightIcon className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" />
          </div>
          <div className="mt-2 truncate text-xs font-medium text-muted-foreground group-hover:text-foreground">More templates</div>
        </button>
      </div>
    </section>
  )
}
