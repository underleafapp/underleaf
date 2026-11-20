import { ArrowRightIcon, PlusIcon } from "@phosphor-icons/react"

import type { TemplateDefinition } from "@/types/template"
import { PagePreviewBlocks } from "@/components/page-preview"
import { previewItemsFromContent } from "@/lib/draft-preview"

/** The starter's real first page in miniature, or a plus for a blank one. */
function StarterPage({ template }: { template: TemplateDefinition }) {
  if (template.id === "blank") {
    return (
      <div className="flex h-full items-center justify-center">
        <PlusIcon className="size-5 text-ink-faint transition-transform duration-200 group-hover:scale-110 group-hover:text-foreground" />
      </div>
    )
  }
  return (
    <div className="h-full px-2.5 pt-3">
      <PagePreviewBlocks items={previewItemsFromContent(template.content)} limit={10} />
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
      <h2 className="mb-3 font-title text-lg">Start a new document</h2>
      <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-2 scrollbar-none">
        {templates.map((template) => (
          <button
            type="button"
            key={template.id}
            onClick={() => onUseTemplate(template)}
            title={template.description}
            className="group w-[112px] shrink-0 text-left focus:outline-none"
          >
            <div className="aspect-[3/4] w-full overflow-hidden rounded-[4px] bg-card shadow-page transition-transform duration-200 group-hover:-translate-y-0.5 group-focus-visible:ring-2 group-focus-visible:ring-ring/50">
              <StarterPage template={template} />
            </div>
            <div className="mt-2 truncate text-xs text-foreground/85">{template.id === "blank" ? "Blank" : template.name}</div>
          </button>
        ))}
        <button
          type="button"
          onClick={onBrowseTemplates}
          className="group w-[112px] shrink-0 text-left focus:outline-none"
        >
          <div className="flex aspect-[3/4] w-full flex-col items-center justify-center gap-1.5 rounded-[4px] border border-dashed border-line-strong text-muted-foreground transition-colors duration-200 group-hover:border-foreground/30 group-hover:text-foreground group-focus-visible:ring-2 group-focus-visible:ring-ring/40">
            <ArrowRightIcon className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" />
          </div>
          <div className="mt-2 truncate text-xs text-muted-foreground group-hover:text-foreground">More templates</div>
        </button>
      </div>
    </section>
  )
}
