import { useState } from "react"
import {
  FolderIcon,
  DotsThreeIcon,
  PencilSimpleIcon,
  TrashIcon,
  PaletteIcon,
} from "@phosphor-icons/react"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from "@/components/ui/dropdown-menu"
import type { Folder, FolderColor } from "@/types/folder"
import { cn } from "@/lib/utils"

export interface FolderCardProps {
  folder: Folder
  subfolderCount?: number
  docCount?: number
  onOpen: () => void
  onRename: () => void
  onChangeColor: (color: FolderColor | null) => void
  onDelete: () => void
  onDropDraft?: (draftId: string, folderId: string) => void
}

const COLOR_CLASSES: Record<FolderColor, { text: string; bg: string; dot: string }> = {
  blue: { text: "text-blue-500", bg: "bg-blue-500/10", dot: "bg-blue-500" },
  purple: { text: "text-purple-500", bg: "bg-purple-500/10", dot: "bg-purple-500" },
  amber: { text: "text-amber-500", bg: "bg-amber-500/10", dot: "bg-amber-500" },
  emerald: { text: "text-emerald-500", bg: "bg-emerald-500/10", dot: "bg-emerald-500" },
  rose: { text: "text-rose-500", bg: "bg-rose-500/10", dot: "bg-rose-500" },
  gray: { text: "text-neutral-500", bg: "bg-neutral-500/10", dot: "bg-neutral-400" },
}

const FOLDER_COLORS: { label: string; value: FolderColor }[] = [
  { label: "Blue", value: "blue" },
  { label: "Purple", value: "purple" },
  { label: "Emerald", value: "emerald" },
  { label: "Amber", value: "amber" },
  { label: "Rose", value: "rose" },
  { label: "Gray", value: "gray" },
]

export function FolderCard({
  folder,
  subfolderCount = 0,
  docCount = 0,
  onOpen,
  onRename,
  onChangeColor,
  onDelete,
  onDropDraft,
}: FolderCardProps) {
  const [isDragOver, setIsDragOver] = useState(false)
  const colorStyle = folder.color && COLOR_CLASSES[folder.color as FolderColor]

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragOver(true)
  }

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragOver(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragOver(false)
    const draftId = e.dataTransfer.getData("application/x-underleaf-draft-id")
    if (draftId && onDropDraft) {
      onDropDraft(draftId, folder.id)
    }
  }

  const parts: string[] = []
  if (subfolderCount > 0) parts.push(`${subfolderCount} folder${subfolderCount !== 1 ? "s" : ""}`)
  parts.push(`${docCount} document${docCount !== 1 ? "s" : ""}`)
  const summaryText = parts.join(", ")

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault()
          onOpen()
        }
      }}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={cn(
        "group relative flex items-center gap-3 px-4 py-3 rounded-xl transition-all cursor-pointer bg-neutral-100/70 dark:bg-neutral-800/50 hover:bg-neutral-200/60 dark:hover:bg-neutral-700/60 border border-transparent hover:border-border/50",
        isDragOver && "ring-2 ring-primary ring-inset bg-primary/10"
      )}
    >
      <div
        className={cn(
          "size-9 rounded-lg flex items-center justify-center shrink-0 transition-colors",
          colorStyle ? colorStyle.bg : "bg-amber-500/10"
        )}
      >
        <FolderIcon
          className={cn("size-5", colorStyle ? colorStyle.text : "text-amber-500")}
          weight="fill"
        />
      </div>

      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium truncate text-foreground leading-tight" title={folder.name}>
          {folder.name}
        </div>
        <div className="text-xs text-muted-foreground/60 mt-0.5 truncate">
          {summaryText}
        </div>
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger
          onClick={(e) => e.stopPropagation()}
          aria-label={`Options for ${folder.name}`}
          className="size-7 rounded-md flex items-center justify-center opacity-0 group-hover:opacity-100 max-md:opacity-100 [@media(hover:none)]:opacity-100 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-all shrink-0 focus:outline-none data-open:opacity-100 text-muted-foreground hover:text-foreground"
        >
          <DotsThreeIcon weight="bold" className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation()
              onRename()
            }}
            className="gap-2 text-xs"
          >
            <PencilSimpleIcon className="size-3.5 text-muted-foreground" />
            Rename
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="gap-2 text-xs">
              <PaletteIcon className="size-3.5 text-muted-foreground" />
              Color tag
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-36">
              <DropdownMenuItem
                onClick={(e) => {
                  e.stopPropagation()
                  onChangeColor(null)
                }}
                className="gap-2 text-xs"
              >
                <span className="size-2.5 rounded-full border border-border" />
                Default
              </DropdownMenuItem>
              {FOLDER_COLORS.map((col) => (
                <DropdownMenuItem
                  key={col.value}
                  onClick={(e) => {
                    e.stopPropagation()
                    onChangeColor(col.value)
                  }}
                  className="gap-2 text-xs"
                >
                  <span className={cn("size-2.5 rounded-full", COLOR_CLASSES[col.value].dot)} />
                  {col.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation()
              onDelete()
            }}
            className="gap-2 text-xs text-destructive focus:text-destructive"
          >
            <TrashIcon className="size-3.5" />
            Delete folder
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
