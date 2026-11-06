import { useQuery } from "@tanstack/react-query"
import {
  CopyIcon,
  DotsThreeIcon,
  FileTextIcon,
  PencilSimpleIcon,
  StarIcon,
  TrashIcon,
} from "@phosphor-icons/react"
import { Checkbox } from "@/components/ui/checkbox"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { DraftMeta } from "@/editor/document/repository"
import { loadDraftPreview, type DraftPreviewItem } from "@/lib/draft-preview"
import { formatRelativeTime } from "@/lib/use-relative-time"
import { cn } from "@/lib/utils"

export type DraftViewMode = "grid" | "list"

export interface DraftCardProps {
  draft: DraftMeta
  isSelected: boolean
  selectionMode: boolean
  viewMode?: DraftViewMode
  onOpen: () => void
  onToggleSelect: () => void
  onRename: () => void
  onDuplicate: () => void
  onDelete: () => void
}

function PreviewBlock({ block }: { block: DraftPreviewItem }) {
  if (block.kind === "divider") return <div className="my-1 h-px bg-foreground/10" />
  if (block.kind === "media") return <div className="my-1 h-8 rounded-sm bg-foreground/[0.06]" />
  if (!block.text) return null
  if (block.kind === "heading") {
    return <div className="line-clamp-1 text-[9.5px] font-semibold leading-snug text-foreground/85">{block.text}</div>
  }
  if (block.kind === "code") {
    return <div className="line-clamp-2 whitespace-pre-line rounded-sm bg-foreground/[0.05] px-1 py-0.5 font-mono text-[7px] leading-snug text-foreground/60">{block.text}</div>
  }
  if (block.kind === "table") {
    return <div className="line-clamp-1 border-y border-foreground/10 py-0.5 text-[7px] text-foreground/55">{block.text}</div>
  }
  return <p className="line-clamp-3 text-[7.5px] leading-[1.45] text-foreground/55">{block.text}</p>
}

function DraftPreview({ draftId }: { draftId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ["draft-preview", draftId],
    queryFn: () => loadDraftPreview(draftId),
    staleTime: 60_000,
    retry: false,
  })

  if (isLoading) {
    return <div className="space-y-1.5 animate-pulse" aria-label="Loading preview"><div className="h-2 w-3/5 rounded-full bg-foreground/10" /><div className="h-1 w-full rounded-full bg-foreground/[0.06]" /><div className="h-1 w-4/5 rounded-full bg-foreground/[0.06]" /><div className="h-1 w-3/5 rounded-full bg-foreground/[0.06]" /></div>
  }

  if (!data?.items.length) {
    return <div className="flex h-full items-center justify-center pb-4 text-[10px] text-muted-foreground/60">Empty</div>
  }

  return <div className="space-y-1">{data.items.slice(0, 14).map((block, index) => <PreviewBlock key={`${block.label}-${index}`} block={block} />)}</div>
}

function DraftActions({ draft, onRename, onDuplicate, onDelete }: Pick<DraftCardProps, "draft" | "onRename" | "onDuplicate" | "onDelete">) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        onClick={(event) => event.stopPropagation()}
        aria-label={`Options for ${draft.title}`}
        className="size-7 shrink-0 rounded-md flex items-center justify-center text-muted-foreground opacity-0 transition-all hover:bg-foreground/10 hover:text-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-ring group-hover:opacity-100 data-open:opacity-100 max-md:opacity-100"
      >
        <DotsThreeIcon weight="bold" className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="bottom" className="w-40">
        <DropdownMenuItem onClick={(event) => { event.stopPropagation(); onRename() }} className="gap-2">
          <PencilSimpleIcon className="size-3.5" />
          Rename
        </DropdownMenuItem>
        <DropdownMenuItem onClick={(event) => { event.stopPropagation(); onDuplicate() }} className="gap-2">
          <CopyIcon className="size-3.5" />
          Duplicate
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={(event) => { event.stopPropagation(); onDelete() }} className="gap-2">
          <TrashIcon className="size-3.5" />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function DraftCard({
  draft,
  isSelected,
  selectionMode,
  viewMode = "grid",
  onOpen,
  onToggleSelect,
  onRename,
  onDuplicate,
  onDelete,
}: DraftCardProps) {
  const isGrid = viewMode === "grid"
  const isStarred = draft.starred === true || draft.isPinned === true

  return (
    <div
      data-vt-item
      role="button"
      tabIndex={0}
      onClick={() => selectionMode ? onToggleSelect() : onOpen()}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault()
          selectionMode ? onToggleSelect() : onOpen()
        }
      }}
      className={cn(
        "group relative w-full cursor-pointer outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/40",
        isGrid ? "flex flex-col rounded-xl" : "flex items-center gap-3 rounded-lg px-3 py-2.5 hover:bg-muted/50",
        !isGrid && isSelected && "bg-primary/10 hover:bg-primary/10",
      )}
    >
      {isGrid ? (
        <>
          <div className={cn(
            "relative h-[168px] overflow-hidden rounded-xl border bg-muted/40 px-5 pt-5 transition-all duration-200",
            isSelected ? "border-primary/50 ring-1 ring-primary/25" : "border-border/60 group-hover:border-foreground/20",
          )}>
            <div className="h-full rounded-t-[3px] bg-card px-3.5 pt-3.5 shadow-[0_1px_3px_rgba(0,0,0,0.06),0_0_0_1px_rgba(0,0,0,0.03)] transition-transform duration-200 group-hover:-translate-y-1">
              <DraftPreview draftId={draft.id} />
            </div>
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-muted/60 to-transparent" />
            {selectionMode && (
              <Checkbox
                checked={isSelected}
                onCheckedChange={onToggleSelect}
                onClick={(event) => event.stopPropagation()}
                ariaLabel={`Select ${draft.title}`}
                className="absolute left-2.5 top-2.5 rounded bg-background/90 p-0.5"
              />
            )}
          </div>
          <div className="flex min-w-0 items-start gap-1 px-0.5 pt-2.5">
            <div className="min-w-0 flex-1">
              <h3 className="truncate text-sm font-medium leading-snug" title={draft.title}>{draft.title || "Untitled document"}</h3>
              <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                {isStarred && <StarIcon weight="fill" aria-label="Starred" className="size-3 text-amber-500" />}
                Edited {formatRelativeTime(draft.updatedAt)}
              </p>
            </div>
            <DraftActions draft={draft} onRename={onRename} onDuplicate={onDuplicate} onDelete={onDelete} />
          </div>
        </>
      ) : (
        <>
          {selectionMode && (
            <Checkbox
              checked={isSelected}
              onCheckedChange={onToggleSelect}
              onClick={(event) => event.stopPropagation()}
              ariaLabel={`Select ${draft.title}`}
            />
          )}
          <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1 truncate text-sm font-medium" title={draft.title}>{draft.title || "Untitled document"}</div>
          {isStarred && <StarIcon weight="fill" aria-label="Starred" className="size-3.5 shrink-0 text-amber-500" />}
          <div className="hidden w-36 shrink-0 text-right text-xs text-muted-foreground sm:block">{formatRelativeTime(draft.updatedAt)}</div>
          <DraftActions draft={draft} onRename={onRename} onDuplicate={onDuplicate} onDelete={onDelete} />
        </>
      )}
    </div>
  )
}

export function DraftCardSkeleton() {
  return (
    <div className="flex animate-pulse flex-col">
      <div className="h-[168px] rounded-xl border border-border/50 bg-muted/40" />
      <div className="mt-3 h-3.5 w-3/4 rounded bg-muted/60" />
      <div className="mt-2 h-3 w-1/2 rounded bg-muted/40" />
    </div>
  )
}
