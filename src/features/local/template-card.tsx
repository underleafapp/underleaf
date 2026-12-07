import { SpinnerGapIcon } from "@phosphor-icons/react"

import { cn } from "@/lib/utils"
import { PreviewBlock } from "./local-document-card"
import type { LocalTemplate } from "./local-home-client"

/** A template as a page: its first blocks in miniature, then its name and what it is for. Click selects, double click starts a document from it. */
export function TemplateCard({ template, selected, loading, disabled, onSelect, onUse }: { template: LocalTemplate; selected: boolean; loading: boolean; disabled: boolean; onSelect(): void; onUse(): void }) {
  return (
    <li className="group relative flex min-w-0 flex-col">
      <button
        type="button"
        aria-pressed={selected}
        disabled={disabled}
        onClick={onSelect}
        onDoubleClick={onUse}
        className="block w-full cursor-default rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
      >
        <span className={cn("relative block h-[124px] overflow-hidden rounded-xl border border-line bg-fill-hover px-3.5 pt-3.5 transition-colors group-hover:border-line-strong dark:bg-black/35", selected && "border-transparent ring-2 ring-brand ring-offset-2 ring-offset-background")}>
          <span className="block h-full overflow-hidden rounded-t-[3px] bg-card px-3.5 pt-3.5 shadow-sm transition-transform duration-200 group-hover:-translate-y-1 dark:bg-foreground/[0.14] dark:shadow-md">
            <div className="space-y-1">{template.blocks.map((block, index) => <PreviewBlock key={index} block={block} />)}</div>
          </span>
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-fill-hover to-transparent dark:from-black/35" />
          {loading ? <span className="absolute inset-0 flex items-center justify-center bg-background/40"><SpinnerGapIcon className="size-5 animate-spin" /></span> : null}
        </span>
      </button>
      <div className="min-w-0 px-0.5 pt-2.5">
        <h3 className="truncate text-ui font-medium leading-snug">{template.name}</h3>
        <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{template.description}</p>
      </div>
    </li>
  )
}
