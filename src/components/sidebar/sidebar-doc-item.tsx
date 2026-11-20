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
  const documentIsSelected = Boolean(isSelected)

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
          "group relative flex items-center gap-2 pl-2.5 pr-2 py-1.5 rounded-md text-ui transition-[color,background-color,transform] duration-100 ease-out active:scale-[0.98] cursor-pointer select-none",
          documentIsSelected
            ? "bg-fill-pressed text-foreground dark:text-white"
            : "hover:bg-fill-hover text-foreground/80"
        )}
      >
        <FileTextIcon
          weight={documentIsSelected ? "fill" : "regular"}
          className={cn("size-3.5 shrink-0", documentIsSelected ? "text-foreground" : "text-ink-faint")}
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
              className="size-5 flex items-center justify-center rounded-md hover:bg-fill-pressed text-muted-foreground hover:text-foreground transition-colors outline-none cursor-pointer"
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
