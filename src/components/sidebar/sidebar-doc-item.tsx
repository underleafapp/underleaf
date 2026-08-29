import {
  FileTextIcon,
  StarIcon,
  DotsThreeIcon,
  PencilSimpleIcon,
  CopySimpleIcon,
  TrashIcon,
} from "@phosphor-icons/react"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import type { DraftMeta } from "@/lib/draft-storage"
import { cn } from "@/lib/utils"

export interface SidebarDocItemProps {
  doc: DraftMeta
  isSelected?: boolean
  isPinned?: boolean
  onSelect: () => void
  onTogglePin: (e: React.MouseEvent) => void
  onRename: () => void
  onDuplicate: () => void
  onDelete: () => void
}

function formatRelativeTime(timestamp: number): string {
  if (!timestamp) return ""
  const diff = Date.now() - timestamp
  if (diff < 60_000) return "just now"
  const mins = Math.floor(diff / 60_000)
  if (mins < 60) return `${mins}m`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  if (days === 1) return "1d"
  if (days < 30) return `${days}d`
  return new Date(timestamp).toLocaleDateString(undefined, { month: "short", day: "numeric" })
}

export function SidebarDocItem({
  doc,
  isSelected,
  isPinned,
  onSelect,
  onTogglePin,
  onRename,
  onDuplicate,
  onDelete,
}: SidebarDocItemProps) {
  const timeAgo = formatRelativeTime(doc.updatedAt)

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault()
          onSelect()
        }
      }}
      className={cn(
        "group relative flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer mac-sb-row select-none",
        isSelected
          ? "bg-neutral-200/80 dark:bg-neutral-800/80 font-semibold text-foreground mac-sb-row-active"
          : "hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 text-foreground/80"
      )}
    >
      <FileTextIcon
        className={cn(
          "size-3.5 shrink-0 mac-sb-icon",
          isSelected ? "text-primary" : "text-muted-foreground"
        )}
      />

      <span className="truncate flex-1 min-w-0" title={doc.title || "Untitled"}>
        {doc.title || "Untitled"}
      </span>

      {timeAgo && (
        <span className="text-[10px] text-muted-foreground/60 shrink-0 tabular-nums group-hover:hidden">
          {timeAgo}
        </span>
      )}

      {/* Hover action buttons: Pin star & Dropdown Menu */}
      <div
        className={cn(
          "shrink-0 flex items-center gap-0.5",
          isPinned ? "opacity-100" : "opacity-0 group-hover:opacity-100 max-md:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity"
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onTogglePin}
          title={isPinned ? "Remove from Favorites" : "Add to Favorites"}
          aria-label={isPinned ? `Unpin ${doc.title || "document"}` : `Pin ${doc.title || "document"}`}
          className={cn(
            "size-5 flex items-center justify-center rounded-md hover:bg-neutral-300/60 dark:hover:bg-neutral-700/60 transition-colors cursor-pointer outline-none",
            isPinned
              ? "text-amber-500 hover:text-amber-600"
              : "text-muted-foreground hover:text-foreground opacity-0 group-hover:opacity-100 max-md:opacity-100 [@media(hover:none)]:opacity-100"
          )}
        >
          <StarIcon className="size-3.5" weight={isPinned ? "fill" : "regular"} />
        </button>

        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`Options for ${doc.title || "Untitled"}`}
            className="size-5 flex items-center justify-center rounded-md hover:bg-neutral-300/60 dark:hover:bg-neutral-700/60 text-muted-foreground hover:text-foreground transition-colors outline-none cursor-pointer"
          >
            <DotsThreeIcon className="size-3.5" weight="bold" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onClick={onTogglePin} className="gap-2 text-xs">
              <StarIcon className={cn("size-3.5", isPinned ? "text-amber-500 fill-amber-500" : "text-muted-foreground")} weight={isPinned ? "fill" : "regular"} />
              {isPinned ? "Remove from Favorites" : "Add to Favorites"}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onRename} className="gap-2 text-xs">
              <PencilSimpleIcon className="size-3.5 text-muted-foreground" />
              Rename
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onDuplicate} className="gap-2 text-xs">
              <CopySimpleIcon className="size-3.5 text-muted-foreground" />
              Duplicate
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={onDelete}
              className="gap-2 text-xs text-destructive focus:text-destructive"
            >
              <TrashIcon className="size-3.5" />
              Move to Trash
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}
