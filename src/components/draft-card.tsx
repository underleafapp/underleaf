import { useQuery } from "@tanstack/react-query"
import { formatDistanceToNow } from "date-fns"
import {
  ArrowsLeftRightIcon,
  CopyIcon,
  DotsThreeIcon,
  FileTextIcon,
  PencilSimpleIcon,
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
import type { DraftMeta } from "@/lib/draft-storage"
import { loadDraftPreview, type DraftPreviewBlock } from "@/lib/draft-preview"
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
  onMoveToFolder: () => void
  onDuplicate: () => void
  onDelete: () => void
}

function formatTimeAgo(dateInput: Date | string | number): string {
  const date = new Date(dateInput)
  if (Number.isNaN(date.getTime())) return "recently"
  try {
    return formatDistanceToNow(date, { addSuffix: true })
  } catch {
    return "recently"
  }
}

function PreviewBlock({ block }: { block: DraftPreviewBlock }) {
  if (block.kind === "divider") {
    return <div className="flex items-center gap-2 py-1.5"><span className="h-px flex-1 bg-border/70" /><span className="text-[8px] uppercase tracking-wider text-muted-foreground/45">{block.label}</span></div>
  }

  return (
    <div className={cn(
      "min-w-0 rounded-md border border-border/35 bg-background/55 px-2 py-1.5",
      block.kind === "heading" && "border-transparent bg-transparent px-0 py-0.5",
      block.kind === "code" && "bg-muted/60 dark:bg-muted/30",
      block.kind === "table" && "border-primary/15",
    )}>
      <div className={cn(
        "truncate text-[8px] font-medium uppercase tracking-[0.08em] text-muted-foreground/55",
        block.kind === "heading" && "text-[9px] normal-case tracking-normal text-foreground/75",
        block.kind === "code" && "font-mono normal-case tracking-normal text-muted-foreground/60",
      )}>
        {block.label}
      </div>
      {block.text && (
        <div className={cn(
          "mt-0.5 line-clamp-2 text-[10px] leading-relaxed text-foreground/75",
          block.kind === "heading" && "line-clamp-1 text-xs font-semibold text-foreground/90",
          block.kind === "code" && "font-mono text-[9px] leading-snug text-foreground/65 whitespace-pre-line",
          block.kind === "table" && "line-clamp-1 text-[9px]",
        )}>
          {block.text}
        </div>
      )}
    </div>
  )
}

function DraftPreview({ draftId }: { draftId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ["draft-preview", draftId],
    queryFn: () => loadDraftPreview(draftId),
    staleTime: 60_000,
    retry: false,
  })

  if (isLoading) {
    return <div className="space-y-2 animate-pulse" aria-label="Loading preview"><div className="h-3 w-2/5 rounded bg-muted/50" /><div className="h-2 w-full rounded bg-muted/40" /><div className="h-2 w-4/5 rounded bg-muted/40" /><div className="h-2 w-3/5 rounded bg-muted/40" /></div>
  }

  if (!data?.blocks.length) {
    return <div className="flex h-full items-center justify-center text-[10px] italic text-muted-foreground/50">No content yet</div>
  }

  return <div className="space-y-1.5">{data.blocks.map((block, index) => <PreviewBlock key={`${block.label}-${index}`} block={block} />)}</div>
}

function DraftActions({ draft, onRename, onMoveToFolder, onDuplicate, onDelete }: Pick<DraftCardProps, "draft" | "onRename" | "onMoveToFolder" | "onDuplicate" | "onDelete">) {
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
        <DropdownMenuItem onClick={(event) => { event.stopPropagation(); onMoveToFolder() }} className="gap-2">
          <ArrowsLeftRightIcon className="size-3.5" />
          Move to...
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
  onMoveToFolder,
  onDuplicate,
  onDelete,
}: DraftCardProps) {
  const isGrid = viewMode === "grid"

  return (
    <div
      role="button"
      tabIndex={0}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData("application/x-underleaf-draft-id", draft.id)
        event.dataTransfer.effectAllowed = "move"
      }}
      onClick={() => selectionMode ? onToggleSelect() : onOpen()}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault()
          selectionMode ? onToggleSelect() : onOpen()
        }
      }}
      className={cn(
        "group relative w-full cursor-pointer rounded-2xl border border-border/50 bg-card transition-all hover:border-border/80 hover:shadow-sm",
        isGrid ? "flex min-h-[220px] flex-col" : "flex items-center gap-3 rounded-xl px-4 py-3",
        isSelected && (isGrid ? "border-primary/50 bg-primary/5 ring-1 ring-primary/20" : "bg-primary/10 dark:bg-primary/20"),
      )}
    >
      {isGrid ? (
        <div className="relative h-[112px] overflow-hidden rounded-t-2xl border-b border-border/35 bg-muted/25 p-3">
          <DraftPreview draftId={draft.id} />
          {selectionMode && (
            <Checkbox
              checked={isSelected}
              onCheckedChange={onToggleSelect}
              onClick={(event) => event.stopPropagation()}
              ariaLabel={`Select ${draft.title}`}
              className="absolute left-2.5 top-2.5 rounded bg-background/80 p-0.5 backdrop-blur-sm"
            />
          )}
        </div>
      ) : (
        selectionMode && (
          <Checkbox
            checked={isSelected}
            onCheckedChange={onToggleSelect}
            onClick={(event) => event.stopPropagation()}
            ariaLabel={`Select ${draft.title}`}
          />
        )
      )}

      {isGrid ? (
        <div className="flex min-w-0 flex-1 flex-col p-4 pt-3">
          <div className="flex min-w-0 items-start gap-2">
            <FileTextIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground/70" />
            <h3 className="min-w-0 flex-1 truncate text-sm font-medium leading-snug" title={draft.title}>{draft.title}</h3>
            <DraftActions draft={draft} onRename={onRename} onMoveToFolder={onMoveToFolder} onDuplicate={onDuplicate} onDelete={onDelete} />
          </div>
          <div className="mt-auto flex items-center gap-2 pt-3 text-xs text-muted-foreground/60">
            <span>{draft.blockCount} block{draft.blockCount !== 1 ? "s" : ""}</span>
            <span aria-hidden="true">·</span>
            <span>{formatTimeAgo(draft.updatedAt)}</span>
          </div>
        </div>
      ) : (
        <>
          <FileTextIcon className="size-5 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium" title={draft.title}>{draft.title}</div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground/60">
              <span>{draft.blockCount} block{draft.blockCount !== 1 ? "s" : ""}</span>
              <span aria-hidden="true">·</span>
              <span>{formatTimeAgo(draft.updatedAt)}</span>
            </div>
          </div>
          <DraftActions draft={draft} onRename={onRename} onMoveToFolder={onMoveToFolder} onDuplicate={onDuplicate} onDelete={onDelete} />
        </>
      )}
    </div>
  )
}

export function DraftCardSkeleton() {
  return (
    <div className="flex min-h-[220px] animate-pulse flex-col overflow-hidden rounded-2xl border border-border/50 bg-card">
      <div className="h-[112px] border-b border-border/35 bg-muted/35 p-3">
        <div className="h-3 w-2/5 rounded bg-muted/50" />
        <div className="mt-3 space-y-2"><div className="h-2 w-full rounded bg-muted/40" /><div className="h-2 w-4/5 rounded bg-muted/40" /><div className="h-2 w-3/5 rounded bg-muted/40" /></div>
      </div>
      <div className="flex flex-1 flex-col p-4">
        <div className="h-4 w-3/4 rounded bg-muted/40" />
        <div className="mt-auto h-3 w-1/2 rounded bg-muted/30" />
      </div>
    </div>
  )
}
