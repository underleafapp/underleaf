import { Spinner } from "@/components/ui/spinner"

import { desktopApp } from "@/lib/desktop-app"
import { cn } from "@/lib/utils"
import { PreviewBlock } from "./local-document-card"
import type { LocalTemplate } from "./local-home-client"
import { PAGE_CHOSEN, PAGE_FRAME, PagePicture } from "./page-picture"

/** A template as the first page it makes, then its name and what it is for. Click selects, double click starts a document from it. */
export function TemplateCard({ template, selected, loading, disabled, onSelect, onUse }: { template: LocalTemplate; selected: boolean; loading: boolean; disabled: boolean; onSelect(): void; onUse(): void }) {
  const picture = desktopApp()?.library?.templatePicture
  return (
    <li className="group relative flex min-w-0 flex-col">
      <button
        type="button"
        data-open-area
        aria-pressed={selected}
        disabled={disabled}
        onClick={onSelect}
        onDoubleClick={onUse}
        className="block w-full cursor-default rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
      >
        <span className={cn(PAGE_FRAME, selected && PAGE_CHOSEN)}>
          <PagePicture load={picture && (() => picture(template.id))} version={template.id}>
            <span className="block space-y-1">{template.blocks.map((block, index) => <PreviewBlock key={index} block={block} />)}</span>
          </PagePicture>
          {loading ? <span className="absolute inset-0 flex items-center justify-center bg-background/40"><Spinner size="md" aria-hidden /></span> : null}
        </span>
      </button>
      <div className="min-w-0 px-0.5 pt-2.5">
        <h3 className="line-clamp-2 text-ui font-medium leading-snug">{template.name}</h3>
        <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{template.description}</p>
      </div>
    </li>
  )
}
