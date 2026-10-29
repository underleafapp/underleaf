import {
  FileTextIcon,
  PushPinIcon,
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

export const DOC_ICON_COLORS = [
  "text-blue-500 dark:text-blue-400",
  "text-purple-500 dark:text-purple-400",
  "text-amber-500 dark:text-amber-400",
  "text-emerald-500 dark:text-emerald-400",
  "text-rose-500 dark:text-rose-400",
  "text-indigo-500 dark:text-indigo-400",
] as const

export function getDocIconColor(colorIndex?: number, docId?: string): string {
  if (typeof colorIndex === "number" && !Number.isNaN(colorIndex)) {
    return DOC_ICON_COLORS[Math.abs(colorIndex) % DOC_ICON_COLORS.length]
  }
  if (docId) {
    let hash = 0
    for (let i = 0; i < docId.length; i++) {
      hash = ((hash << 5) - hash) + docId.charCodeAt(i)
      hash |= 0
    }
    return DOC_ICON_COLORS[Math.abs(hash) % DOC_ICON_COLORS.length]
  }
  return DOC_ICON_COLORS[0]
}

export interface SidebarDocItemProps {
  doc: DraftMeta
  isSelected?: boolean
  isPinned?: boolean
  colorIndex?: number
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
  colorIndex,
  onSelect,
  onTogglePin,
  onRename,
  onDuplicate,
  onDelete,
}: SidebarDocItemProps) {
  const documentIsSelected = Boolean(isSelected)
  const docColorClass = getDocIconColor(colorIndex, doc.id)

  return (
    <div className="select-none">
      <div
        role="button"
        tabIndex={0}
        onClick={onSelect}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault()
            onSelect()
          }
        }}
        className={cn(
          "group relative flex items-center gap-2 pl-2.5 pr-2 py-1.5 rounded-lg text-[13px] transition-[color,background-color,transform] duration-100 ease-out active:scale-[0.98] cursor-pointer mac-sb-row select-none",
          documentIsSelected
            ? "bg-neutral-200/80 dark:bg-neutral-800/80 text-foreground dark:text-white mac-sb-row-active"
            : "hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 text-foreground/80"
        )}
      >
        <FileTextIcon
          weight={documentIsSelected ? "fill" : "regular"}
          className={cn(
            "size-3.5 shrink-0 mac-sb-icon",
            docColorClass
          )}
        />

        <span className="truncate flex-1 min-w-0" title={doc.title || "Untitled"}>
          {doc.title || "Untitled"}
        </span>

        {/* Overflow action: ellipsis dropdown containing Pin, Rename, Duplicate, Delete */}
        <div
          className={cn(
            "shrink-0 flex items-center",
            "opacity-0 group-hover:opacity-100 max-md:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity",
            "group-has-[[data-state=open]]:opacity-100"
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
                <PushPinIcon className={cn("size-3.5", isPinned ? "text-primary" : "text-muted-foreground")} weight={isPinned ? "fill" : "regular"} />
                {isPinned ? "Unpin" : "Pin"}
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
    </div>
  )
}
