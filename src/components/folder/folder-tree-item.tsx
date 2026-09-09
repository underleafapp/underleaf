import { useMemo, useState } from "react"
import {
  FolderIcon,
  FolderOpenIcon,
  CaretRightIcon,
  DotsThreeIcon,
  PlusIcon,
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
import type { FolderTreeItem as FolderTreeItemType, FolderColor } from "@/types/folder"
import type { DraftMeta } from "@/editor/document/repository"
import type { SessionListItem } from "@/types/session"
import { SidebarDocItem } from "@/components/sidebar/sidebar-doc-item"
import { cn } from "@/lib/utils"

export interface FolderTreeItemProps {
  item: FolderTreeItemType
  isExpanded: boolean
  onToggleExpand: () => void
  activeDraftId?: string | null
  draftsInFolder?: DraftMeta[]
  expandedFolderIds?: Set<string>
  onToggleFolderExpanded?: (folderId: string) => void
  draftsByFolderId?: Map<string, DraftMeta[]>
  pinnedIds?: string[]
  onSelectDraft: (id: string) => void
  onTogglePinDraft: (id: string, e: React.MouseEvent) => void
  onRenameDraft: (draft: DraftMeta) => void
  onDuplicateDraft: (draft: DraftMeta) => void
  onDeleteDraft: (draft: DraftMeta) => void
  onCreateDraftInFolder: (folderId: string) => void
  onCreateSubfolder: (parentFolderId: string) => void
  onRenameFolder: (folderId: string, currentName: string) => void
  onChangeFolderColor: (folderId: string, color: FolderColor | null) => void
  onDeleteFolder: (folderId: string) => void
  onDropDraftToFolder?: (draftId: string, targetFolderId: string) => void
  chatSessionsByDraftId?: Map<string, SessionListItem[]>
  expandedDocumentIds?: Set<string>
  activeChatId?: string | null
  onToggleDocumentExpanded?: (draftId: string) => void
  onSelectChat?: (draftId: string, chatId: string) => void
  onNewChat?: (draftId: string) => void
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

export function FolderTreeItem({
  item,
  isExpanded,
  onToggleExpand,
  activeDraftId,
  draftsInFolder = [],
  expandedFolderIds,
  onToggleFolderExpanded,
  draftsByFolderId,
  pinnedIds = [],
  onSelectDraft,
  onTogglePinDraft,
  onRenameDraft,
  onDuplicateDraft,
  onDeleteDraft,
  onCreateDraftInFolder,
  onCreateSubfolder,
  onRenameFolder,
  onChangeFolderColor,
  onDeleteFolder,
  onDropDraftToFolder,
  chatSessionsByDraftId,
  expandedDocumentIds,
  activeChatId,
  onToggleDocumentExpanded,
  onSelectChat,
  onNewChat,
}: FolderTreeItemProps) {
  const pinnedIdSet = useMemo(() => new Set(pinnedIds), [pinnedIds])
  const [isDragOver, setIsDragOver] = useState(false)
  const colorStyle = item.color && COLOR_CLASSES[item.color as FolderColor]
  const totalItems = (item.children?.length ?? 0) + (draftsInFolder?.length ?? 0)

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (!isDragOver) setIsDragOver(true)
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
    if (draftId && onDropDraftToFolder) {
      onDropDraftToFolder(draftId, item.id)
    }
  }

  return (
    <div className="select-none">
      {/* Folder Header Row */}
      <div
        role="button"
        tabIndex={0}
        onClick={onToggleExpand}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault()
            onToggleExpand()
          }
        }}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        style={{ paddingLeft: `${item.depth * 12 + 6}px` }}
        className={cn(
          "group relative flex items-center gap-1.5 py-1.5 pr-2 rounded-lg text-xs font-medium transition-colors cursor-pointer mac-sb-row text-foreground/80 hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60",
          isDragOver && "ring-2 ring-primary ring-inset bg-primary/10"
        )}
      >
        {/* Expand/Collapse Chevron */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onToggleExpand()
          }}
          className="size-4 flex items-center justify-center rounded text-muted-foreground hover:text-foreground transition-transform"
          aria-label={isExpanded ? `Collapse ${item.name}` : `Expand ${item.name}`}
        >
          <CaretRightIcon
            className={cn("size-3 transition-transform duration-150", isExpanded && "rotate-90")}
            weight="bold"
          />
        </button>

        {/* Folder Icon */}
        {isExpanded ? (
          <FolderOpenIcon
            className={cn("size-3.5 shrink-0", colorStyle ? colorStyle.text : "text-amber-500")}
            weight="fill"
          />
        ) : (
          <FolderIcon
            className={cn("size-3.5 shrink-0", colorStyle ? colorStyle.text : "text-amber-500")}
            weight="fill"
          />
        )}

        {/* Folder Name */}
        <span className="truncate flex-1 min-w-0" title={item.name}>
          {item.name}
        </span>

        {/* Item count badge (when not hovering) */}
        {totalItems > 0 && (
          <span className="text-[10px] text-muted-foreground/50 tabular-nums shrink-0 group-hover:hidden px-1">
            {totalItems}
          </span>
        )}

        {/* Hover action menu & quick add */}
        <div
          className="shrink-0 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 max-md:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => onCreateDraftInFolder(item.id)}
            title="New document in folder"
            aria-label="New document in folder"
            className="size-5 flex items-center justify-center rounded-md hover:bg-neutral-300/60 dark:hover:bg-neutral-700/60 text-muted-foreground hover:text-foreground transition-colors cursor-pointer outline-none"
          >
            <PlusIcon className="size-3" weight="bold" />
          </button>

          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={`Folder options for ${item.name}`}
              className="size-5 flex items-center justify-center rounded-md hover:bg-neutral-300/60 dark:hover:bg-neutral-700/60 text-muted-foreground hover:text-foreground transition-colors outline-none cursor-pointer"
            >
              <DotsThreeIcon className="size-3.5" weight="bold" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem onClick={() => onCreateDraftInFolder(item.id)} className="gap-2 text-xs">
                <PlusIcon className="size-3.5 text-muted-foreground" />
                New document
              </DropdownMenuItem>
              {item.depth < 4 && (
                <DropdownMenuItem onClick={() => onCreateSubfolder(item.id)} className="gap-2 text-xs">
                  <FolderIcon className="size-3.5 text-muted-foreground" />
                  New subfolder
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => onRenameFolder(item.id, item.name)} className="gap-2 text-xs">
                <PencilSimpleIcon className="size-3.5 text-muted-foreground" />
                Rename
              </DropdownMenuItem>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger className="gap-2 text-xs">
                  <PaletteIcon className="size-3.5 text-muted-foreground" />
                  Color tag
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-36">
                  <DropdownMenuItem onClick={() => onChangeFolderColor(item.id, null)} className="gap-2 text-xs">
                    <span className="size-2.5 rounded-full border border-border" />
                    Default
                  </DropdownMenuItem>
                  {FOLDER_COLORS.map((col) => (
                    <DropdownMenuItem
                      key={col.value}
                      onClick={() => onChangeFolderColor(item.id, col.value)}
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
                onClick={() => onDeleteFolder(item.id)}
                className="gap-2 text-xs text-destructive focus:text-destructive"
              >
                <TrashIcon className="size-3.5" />
                Delete folder
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Expanded Children: Subfolders & Documents */}
      {isExpanded && (
        <div className="space-y-0.5 mt-0.5">
          {/* Subfolders */}
          {item.children?.map((child) => (
            <FolderTreeItem
              key={child.id}
              item={child}
              isExpanded={expandedFolderIds?.has(child.id) ?? false}
              onToggleExpand={() => onToggleFolderExpanded?.(child.id)}
              activeDraftId={activeDraftId}
              draftsInFolder={draftsByFolderId?.get(child.id) ?? []}
              expandedFolderIds={expandedFolderIds}
              onToggleFolderExpanded={onToggleFolderExpanded}
              draftsByFolderId={draftsByFolderId}
              pinnedIds={pinnedIds}
              onSelectDraft={onSelectDraft}
              onTogglePinDraft={onTogglePinDraft}
              onRenameDraft={onRenameDraft}
              onDuplicateDraft={onDuplicateDraft}
              onDeleteDraft={onDeleteDraft}
              onCreateDraftInFolder={onCreateDraftInFolder}
              onCreateSubfolder={onCreateSubfolder}
              onRenameFolder={onRenameFolder}
              onChangeFolderColor={onChangeFolderColor}
              onDeleteFolder={onDeleteFolder}
              onDropDraftToFolder={onDropDraftToFolder}
              chatSessionsByDraftId={chatSessionsByDraftId}
              expandedDocumentIds={expandedDocumentIds}
              activeChatId={activeChatId}
              onToggleDocumentExpanded={onToggleDocumentExpanded}
              onSelectChat={onSelectChat}
              onNewChat={onNewChat}
            />
          ))}

          {/* Documents inside this folder */}
          {draftsInFolder.map((doc, index) => (
            <div key={doc.id} style={{ paddingLeft: `${(item.depth + 1) * 12 + 6}px` }}>
              <SidebarDocItem
                doc={doc}
                colorIndex={index}
                isSelected={activeDraftId === doc.id}
                isPinned={pinnedIdSet.has(doc.id)}
                onSelect={() => onSelectDraft(doc.id)}
                onTogglePin={(e) => onTogglePinDraft(doc.id, e)}
                onRename={() => onRenameDraft(doc)}
                onDuplicate={() => onDuplicateDraft(doc)}
                onDelete={() => onDeleteDraft(doc)}
                chats={chatSessionsByDraftId?.get(doc.id) ?? []}
                activeChatId={activeChatId}
                isExpanded={expandedDocumentIds?.has(doc.id) ?? false}
                onToggleExpand={() => onToggleDocumentExpanded?.(doc.id)}
                onSelectChat={(chatId) => onSelectChat?.(doc.id, chatId)}
                onNewChat={() => onNewChat?.(doc.id)}
              />
            </div>
          ))}

          {/* Empty folder notice */}
          {totalItems === 0 && (
            <p
              style={{ paddingLeft: `${(item.depth + 1) * 12 + 10}px` }}
              className="py-1 text-[11px] text-muted-foreground/40 italic"
            >
              Empty folder
            </p>
          )}
        </div>
      )}
    </div>
  )
}
