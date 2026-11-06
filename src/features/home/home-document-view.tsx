import {
  CaretDownIcon,
  CheckIcon,
  ListIcon,
  SquaresFourIcon,
  TrashIcon,
  UploadSimpleIcon,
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
import { HomeStartRow } from "./home-start-row"
import type { DraftSortOption } from "@/features/documents/selectors"

const SORT_OPTIONS: Array<{ value: DraftSortOption; label: string }> = [
  { value: "updated-desc", label: "Last edited" },
  { value: "updated-asc", label: "Oldest edited" },
  { value: "title-asc", label: "Name A–Z" },
  { value: "title-desc", label: "Name Z–A" },
]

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
  onBrowseTemplates: () => void
  onImport: () => void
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
  onBrowseTemplates,
  onImport,
}: HomeDocumentViewProps) {
  const hasDrafts = visibleDrafts.length > 0
  return (
    <div className="mx-auto w-full max-w-6xl pt-8">
      <HomeStartRow templates={templates} onUseTemplate={onUseTemplate} onBrowseTemplates={onBrowseTemplates} />
      <SharedWithYou onOpen={onOpenDraft} />
      <section aria-label="Your documents">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm text-muted-foreground">
            {selectionMode ? `${selected.size} selected` : <>Your documents{hasDrafts && <span className="ml-1.5 text-muted-foreground/60 tabular-nums">{visibleDrafts.length}</span>}</>}
          </h2>
          {selectionMode ? (
            <div className="flex items-center gap-1 overflow-x-auto max-w-full pb-0.5 scrollbar-none">
              <Button variant="ghost" size="sm" className="text-xs" onClick={onSelectAll} disabled={visibleDrafts.length === 0 || visibleDrafts.every((draft) => selected.has(draft.id))}>Select all</Button>
              <Button variant="ghost" size="sm" className="text-xs" onClick={onDeselectAll} disabled={selected.size === 0}>Deselect all</Button>
              <Button variant="destructive" size="sm" className="text-xs" onClick={onDeleteSelected} disabled={selected.size === 0}><TrashIcon data-icon="inline-start" />Delete ({selected.size})</Button>
              <Button variant="ghost" size="sm" className="text-xs" onClick={onExitSelection}>Done</Button>
            </div>
          ) : hasDrafts && (
            <div className="flex items-center gap-1">
              <DropdownMenu>
                <DropdownMenuTrigger className="flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus:outline-none">{SORT_OPTIONS.find((option) => option.value === sortBy)?.label ?? "Last edited"}<CaretDownIcon className="size-3" /></DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-40">
                  {SORT_OPTIONS.map((option) => <DropdownMenuItem key={option.value} onClick={() => onSortChange(option.value)} className="gap-2 text-xs"><span className="flex-1">{option.label}</span>{sortBy === option.value && <CheckIcon className="size-3.5 text-foreground" />}</DropdownMenuItem>)}
                </DropdownMenuContent>
              </DropdownMenu>
              <div className="flex items-center gap-0.5 rounded-lg bg-muted/60 p-0.5">
                <Button variant="ghost" size="icon-sm" className={cn("size-6 rounded-md text-muted-foreground", documentView === "grid" && "bg-background text-foreground shadow-xs hover:bg-background")} aria-label="Grid view" aria-pressed={documentView === "grid"} onClick={() => onViewChange("grid")}><SquaresFourIcon className="size-3.5" /></Button>
                <Button variant="ghost" size="icon-sm" className={cn("size-6 rounded-md text-muted-foreground", documentView === "list" && "bg-background text-foreground shadow-xs hover:bg-background")} aria-label="List view" aria-pressed={documentView === "list"} onClick={() => onViewChange("list")}><ListIcon className="size-3.5" /></Button>
              </div>
              <Button variant="ghost" size="sm" className="h-7 text-xs text-muted-foreground hover:text-foreground" onClick={onStartSelection}>Select</Button>
            </div>
          )}
        </div>
        {isLoading ? (
          <div className="grid grid-cols-2 gap-x-5 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">{Array.from({ length: 5 }).map((_, index) => <DraftCardSkeleton key={index} />)}</div>
        ) : hasDrafts ? (
          <div className={cn(documentView === "grid" ? "grid grid-cols-2 gap-x-5 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" : "flex flex-col divide-y divide-border/40")}>
            {visibleDrafts.map((draft) => <DraftCard key={draft.id} draft={draft} isSelected={selectionMode && selected.has(draft.id)} selectionMode={selectionMode} viewMode={documentView} onOpen={() => onOpenDraft(draft.id)} onToggleSelect={() => onToggleSelect(draft.id)} onRename={() => onRename(draft)} onDuplicate={() => onDuplicate(draft)} onDelete={() => onDelete(draft.id)} />)}
          </div>
        ) : (
          <div className="flex flex-col items-center rounded-xl border border-dashed border-border/70 px-6 py-14 text-center">
            <p className="text-sm font-medium">No documents yet</p>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">Pick a starter above, ask your agent to write one, or bring in a PDF, Word or .underleaf file. You can also drop a file anywhere on this page.</p>
            <Button variant="outline" size="sm" className="mt-5 gap-1.5 rounded-full text-xs" onClick={onImport}><UploadSimpleIcon className="size-3.5" />Import a file</Button>
          </div>
        )}
      </section>
    </div>
  )
}
