import { CardPreview, PreviewBlocks } from "./card-preview"
import type { LocalTemplate } from "./local-home-client"

/** A template's opening blocks, name and description. Click selects, double click starts a document from it. */
export function TemplateCard({ template, selected, loading, disabled, onSelect, onUse }: { template: LocalTemplate; selected: boolean; loading: boolean; disabled: boolean; onSelect(): void; onUse(): void }) {
  return (
    <li className="group relative flex min-w-0 flex-col">
      <button
        type="button"
        data-open-area
        aria-label={template.name}
        aria-pressed={selected}
        disabled={disabled}
        onClick={onSelect}
        onDoubleClick={onUse}
        className="block w-full cursor-default rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
      >
        <CardPreview selected={selected} opening={loading}>
          <PreviewBlocks blocks={template.blocks} />
        </CardPreview>
      </button>
      <div className="min-w-0 px-0.5 pt-2.5">
        <h3 className="line-clamp-2 text-ui font-medium leading-snug">{template.name}</h3>
        <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{template.description}</p>
      </div>
    </li>
  )
}
