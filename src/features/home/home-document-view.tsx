import {
  BookIcon,
  CaretDownIcon,
  CodeIcon,
  FileTextIcon,
  FlaskIcon,
  ListIcon,
  NotePencilIcon,
  SortAscendingIcon,
  SortDescendingIcon,
  SquaresFourIcon,
  TrashIcon,
} from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { DraftCard, DraftCardSkeleton, type DraftViewMode } from "@/components/draft-card"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"
import type { DraftMeta } from "@/editor/document/repository"
import { SharedWithYou } from "@/features/sharing/shared-with-you"
import type { TemplateDefinition } from "@/types/template"
import type { DraftSortOption } from "@/features/documents/selectors"

const SORT_OPTIONS: Array<{ value: DraftSortOption; label: string; icon: typeof SortAscendingIcon }> = [
  { value: "updated-desc", label: "Most Recent", icon: SortDescendingIcon },
  { value: "updated-asc", label: "Oldest First", icon: SortAscendingIcon },
  { value: "title-asc", label: "Name A–Z", icon: SortAscendingIcon },
  { value: "title-desc", label: "Name Z–A", icon: SortDescendingIcon },
  { value: "nodes-desc", label: "Most Nodes", icon: SortDescendingIcon },
  { value: "nodes-asc", label: "Fewest Nodes", icon: SortAscendingIcon },
]

const TEMPLATE_ICONS: Record<string, typeof FileTextIcon> = {
  "file-text": FileTextIcon,
  book: BookIcon,
  code: CodeIcon,
  "note-pencil": NotePencilIcon,
  flask: FlaskIcon,
}

export interface HomeDocumentViewProps {
  isLoading: boolean
  visibleDrafts: DraftMeta[]
  templates: TemplateDefinition[]
  sortBy: DraftSortOption
  documentView: DraftViewMode
  selectionMode: boolean
  selected: ReadonlySet<string>
  onSortChange: (sortBy: DraftSortOption) => void
  onViewChange: (view: DraftViewMode) => void
  onStartSelection: () => void
  onSelectAll: () => void
  onDeselectAll: () => void
  onDeleteSelected: () => void
  onExitSelection: () => void
  onOpenDraft: (id: string) => void
  onToggleSelect: (id: string) => void
  onRename: (draft: DraftMeta) => void
  onDuplicate: (draft: DraftMeta) => void
  onDelete: (id: string) => void
  onUseTemplate: (template: TemplateDefinition) => void
}

export function HomeDocumentView({
  isLoading,
  visibleDrafts,
  templates,
  sortBy,
  documentView,
  selectionMode,
  selected,
  onSortChange,
  onViewChange,
  onStartSelection,
  onSelectAll,
  onDeselectAll,
  onDeleteSelected,
  onExitSelection,
  onOpenDraft,
  onToggleSelect,
  onRename,
  onDuplicate,
  onDelete,
  onUseTemplate,
}: HomeDocumentViewProps) {
  return (
    <div className="pt-6">
      {(isLoading || visibleDrafts.length > 0) && (
        <div className="mb-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm text-muted-foreground">{selectionMode ? `${selected.size} selected` : "All documents"}</h2>
            {selectionMode ? (
              <div className="flex items-center gap-1 overflow-x-auto max-w-full pb-0.5 scrollbar-none">
                <Button variant="ghost" size="sm" className="text-xs" onClick={onSelectAll} disabled={visibleDrafts.length === 0 || visibleDrafts.every((draft) => selected.has(draft.id))}>Select all</Button>
                <Button variant="ghost" size="sm" className="text-xs" onClick={onDeselectAll} disabled={selected.size === 0}>Deselect all</Button>
                <Button variant="destructive" size="sm" className="text-xs" onClick={onDeleteSelected} disabled={selected.size === 0}><TrashIcon data-icon="inline-start" />Delete ({selected.size})</Button>
                <Button variant="ghost" size="sm" className="text-xs" onClick={onExitSelection}>Done</Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                <DropdownMenu>
                  <DropdownMenuTrigger className="text-xs text-muted-foreground/60 hover:text-foreground flex items-center gap-1 transition-colors focus:outline-none">{SORT_OPTIONS.find((option) => option.value === sortBy)?.label ?? "Most Recent"}<CaretDownIcon className="size-3" /></DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-40">
                    {SORT_OPTIONS.map((option) => { const Icon = option.icon; return <DropdownMenuItem key={option.value} onClick={() => onSortChange(option.value)} className="gap-2"><Icon className="size-3.5" /><span className={sortBy === option.value ? "font-medium" : ""}>{option.label}</span>{sortBy === option.value && <span className="ml-auto text-primary text-xs">✓</span>}</DropdownMenuItem> })}
                  </DropdownMenuContent>
                </DropdownMenu>
                <div className="flex items-center gap-0.5 rounded-lg border border-border/50 p-0.5">
                  <Button variant="ghost" size="icon-sm" className={cn("rounded-md", documentView === "grid" && "bg-accent")} aria-label="Grid view" aria-pressed={documentView === "grid"} onClick={() => onViewChange("grid")}><SquaresFourIcon className="size-3.5" /></Button>
                  <Button variant="ghost" size="icon-sm" className={cn("rounded-md", documentView === "list" && "bg-accent")} aria-label="List view" aria-pressed={documentView === "list"} onClick={() => onViewChange("list")}><ListIcon className="size-3.5" /></Button>
                </div>
                <Button variant="ghost" size="sm" className="text-xs" onClick={onStartSelection}>Select</Button>
              </div>
            )}
          </div>
          {isLoading ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{Array.from({ length: 6 }).map((_, index) => <DraftCardSkeleton key={index} />)}</div>
          ) : visibleDrafts.length > 0 ? (
            <div className={cn("gap-3", documentView === "grid" ? "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4" : "flex flex-col")}>
              {visibleDrafts.map((draft) => <DraftCard key={draft.id} draft={draft} isSelected={selectionMode && selected.has(draft.id)} selectionMode={selectionMode} viewMode={documentView} onOpen={() => onOpenDraft(draft.id)} onToggleSelect={() => onToggleSelect(draft.id)} onRename={() => onRename(draft)} onDuplicate={() => onDuplicate(draft)} onDelete={() => onDelete(draft.id)} />)}
            </div>
          ) : <p className="text-xs text-muted-foreground/60 italic py-2">No documents yet</p>}
        </div>
      )}
      <SharedWithYou onOpen={onOpenDraft} />
      <div className="mb-5"><h2 className="text-sm text-muted-foreground">Start with a pre-built template</h2></div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {templates.map((template) => { const Icon = (template.icon && TEMPLATE_ICONS[template.icon]) || FileTextIcon; return <button type="button" key={template.id} onClick={() => onUseTemplate(template)} className="flex items-start gap-3 p-4 rounded-xl bg-neutral-100/70 dark:bg-neutral-800/50 hover:bg-neutral-200/60 dark:hover:bg-neutral-700/60 transition-colors text-left"><Icon className="size-5 shrink-0 mt-0.5 text-muted-foreground" /><div className="min-w-0"><div className="text-sm font-medium">{template.name}</div><div className="text-xs text-muted-foreground/60 mt-0.5 line-clamp-2">{template.description}</div></div></button> })}
      </div>
    </div>
  )
}
