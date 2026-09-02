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
import type { DraftMeta } from "@/editor/document/repository"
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
        "group relative flex items-center gap-2 pl-2.5 pr-4 py-2 rounded-lg text-[13px] transition-[color,background-color,transform] duration-100 ease-out active:scale-[0.98] cursor-pointer mac-sb-row select-none",
        isSelected
          ? "bg-neutral-200/80 dark:bg-neutral-800/80 text-foreground dark:text-white mac-sb-row-active"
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

      {/* Star control */}
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onTogglePin(e) }}
        title={isPinned ? "Remove from Starred" : "Add to Starred"}
        aria-label={isPinned ? `Unpin ${doc.title || "document"}` : `Pin ${doc.title || "document"}`}
        className={cn(
          "absolute right-8 top-1/2 -translate-y-1/2 size-5 items-center justify-center rounded-md hover:bg-neutral-300/60 dark:hover:bg-neutral-700/60 transition-colors cursor-pointer outline-none",
          isPinned ? "flex text-amber-500 hover:text-amber-600" : "hidden group-hover:flex text-muted-foreground hover:text-foreground"
        )}
      >
        <StarIcon className="size-3.5" weight={isPinned ? "fill" : "regular"} />
      </button>

      {/* Overflow action, replacing the timestamp on hover */}
      <div
        className={cn(
          "absolute right-2 top-1/2 -translate-y-1/2 shrink-0 flex items-center gap-0.5 bg-neutral-200/90 dark:bg-neutral-800/90 rounded-md",
          "opacity-0 group-hover:opacity-100 max-md:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity"
        )}
        onClick={(e) => e.stopPropagation()}
      >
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
              {isPinned ? "Remove from Starred" : "Add to Starred"}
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
