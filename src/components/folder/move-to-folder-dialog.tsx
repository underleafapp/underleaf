import { useState, useMemo, useEffect } from "react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  FolderIcon,
  FolderOpenIcon,
  HouseSimpleIcon,
  PlusIcon,
  MagnifyingGlassIcon,
  CheckIcon,
} from "@phosphor-icons/react"
import { useFolders, useCreateFolder, useMoveDraftsToFolder } from "@/hooks/use-folders"
import { buildFolderTree, type FolderTreeItem, type FolderColor } from "@/types/folder"
import { cn } from "@/lib/utils"

export interface MoveToFolderDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  draftIds: string[]
  currentFolderId?: string | null
  documentTitle?: string
}

const COLOR_CLASSES: Record<FolderColor, string> = {
  blue: "text-blue-500",
  purple: "text-purple-500",
  amber: "text-amber-500",
  emerald: "text-emerald-500",
  rose: "text-rose-500",
  gray: "text-neutral-500",
}

export function MoveToFolderDialog({
  open,
  onOpenChange,
  draftIds,
  currentFolderId = null,
  documentTitle,
}: MoveToFolderDialogProps) {
  const { data: folders = [] } = useFolders({ enabled: open })
  const createFolderMutation = useCreateFolder()
  const moveDraftsMutation = useMoveDraftsToFolder()

  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(currentFolderId)
  const [searchQuery, setSearchQuery] = useState("")
  const [creatingNew, setCreatingNew] = useState(false)
  const [newFolderName, setNewFolderName] = useState("")

  useEffect(() => {
    if (open) {
      setSelectedFolderId(currentFolderId ?? null)
      setSearchQuery("")
      setCreatingNew(false)
      setNewFolderName("")
    }
  }, [open, currentFolderId])

  const folderTree = useMemo(() => buildFolderTree(folders), [folders])

  const filteredTree = useMemo(() => {
    const q = searchQuery.toLowerCase().trim()
    if (!q) return folderTree

    function filterItem(item: FolderTreeItem): FolderTreeItem | null {
      const match = item.name.toLowerCase().includes(q)
      const matchingChildren = item.children
        .map(filterItem)
        .filter((c): c is FolderTreeItem => c !== null)

      if (match || matchingChildren.length > 0) {
        return { ...item, children: matchingChildren }
      }
      return null
    }

    return folderTree.map(filterItem).filter((c): c is FolderTreeItem => c !== null)
  }, [folderTree, searchQuery])

  const handleCreateInlineFolder = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!newFolderName.trim()) return
    try {
      const created = await createFolderMutation.mutateAsync({
        name: newFolderName.trim(),
        parentId: selectedFolderId,
      })
      setSelectedFolderId(created.id)
      setCreatingNew(false)
      setNewFolderName("")
    } catch {
      // Error handled by hook toast
    }
  }

  const handleConfirmMove = async () => {
    if (selectedFolderId === currentFolderId) {
      onOpenChange(false)
      return
    }
    try {
      await moveDraftsMutation.mutateAsync({
        draftIds,
        folderId: selectedFolderId,
      })
      onOpenChange(false)
    } catch {
      // Error handled by mutation toast
    }
  }

  const isSameFolder = selectedFolderId === currentFolderId
  const count = draftIds.length
  const title =
    count === 1
      ? `Move "${documentTitle || "document"}"`
      : `Move ${count} documents`

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Select a destination folder or move to root.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 pt-1">
          {/* Search bar */}
          <div className="relative">
            <MagnifyingGlassIcon className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter folders…"
              className="h-8.5 pl-8 text-xs"
            />
          </div>

          {/* Folder selection tree list */}
          <div className="max-h-64 overflow-y-auto border border-border/50 rounded-lg p-1 space-y-0.5 bg-muted/20">
            {/* Root / All Documents Option */}
            <button
              type="button"
              onClick={() => setSelectedFolderId(null)}
              className={cn(
                "w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors text-left cursor-pointer",
                selectedFolderId === null
                  ? "bg-primary text-primary-foreground font-semibold"
                  : "hover:bg-neutral-200/60 dark:hover:bg-neutral-800/60 text-foreground"
              )}
            >
              <HouseSimpleIcon className="size-3.5 shrink-0" />
              <span className="truncate flex-1">Root (No Folder)</span>
              {selectedFolderId === null && <CheckIcon className="size-3.5 shrink-0" weight="bold" />}
            </button>

            {/* Folder Tree Items */}
            {filteredTree.map(function renderNode(item: FolderTreeItem) {
              const isSelected = selectedFolderId === item.id
              const colorClass = item.color && COLOR_CLASSES[item.color as FolderColor]
              return (
                <div key={item.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedFolderId(item.id)}
                    style={{ paddingLeft: `${item.depth * 12 + 10}px` }}
                    className={cn(
                      "w-full flex items-center gap-2 py-1.5 pr-2 rounded-md text-xs font-medium transition-colors text-left cursor-pointer",
                      isSelected
                        ? "bg-primary text-primary-foreground font-semibold"
                        : "hover:bg-neutral-200/60 dark:hover:bg-neutral-800/60 text-foreground"
                    )}
                  >
                    {isSelected ? (
                      <FolderOpenIcon className="size-3.5 shrink-0" weight="fill" />
                    ) : (
                      <FolderIcon
                        className={cn("size-3.5 shrink-0", colorClass || "text-amber-500")}
                        weight="fill"
                      />
                    )}
                    <span className="truncate flex-1" title={item.name}>
                      {item.name}
                    </span>
                    {isSelected && <CheckIcon className="size-3.5 shrink-0" weight="bold" />}
                  </button>
                  {item.children?.map(renderNode)}
                </div>
              )
            })}

            {folders.length === 0 && (
              <p className="text-center py-4 text-xs text-muted-foreground">No folders yet</p>
            )}
          </div>

          {/* Inline Create Folder */}
          {creatingNew ? (
            <form onSubmit={handleCreateInlineFolder} className="flex items-center gap-2">
              <Input
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="New folder name"
                autoFocus
                className="h-8 text-xs flex-1"
              />
              <Button
                type="submit"
                size="sm"
                className="h-8 text-xs"
                disabled={!newFolderName.trim() || createFolderMutation.isPending}
              >
                Create
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 text-xs"
                onClick={() => setCreatingNew(false)}
              >
                Cancel
              </Button>
            </form>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCreatingNew(true)}
              className="w-full text-xs gap-1.5 h-8 font-normal justify-start text-muted-foreground hover:text-foreground"
            >
              <PlusIcon className="size-3" weight="bold" />
              <span>Create new folder</span>
            </Button>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={handleConfirmMove}
            disabled={isSameFolder || moveDraftsMutation.isPending}
          >
            {moveDraftsMutation.isPending ? "Moving…" : "Move here"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
