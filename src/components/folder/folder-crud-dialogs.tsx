import { useState, type Dispatch, type FormEvent, type SetStateAction } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog"
import {
  useCreateFolder,
  useDeleteFolder,
  useUpdateFolder,
} from "@/hooks/use-folders"
import type { Folder } from "@/types/folder"

export type FolderCrudTarget = Pick<Folder, "id" | "name">

export interface UseFolderCrudOptions {
  onCreated?: (folder: Folder, parentId: string | null) => void
  onDeleted?: (folderId: string) => void
}

export interface FolderCrudController {
  newFolderOpen: boolean
  newFolderParentId: string | null
  newFolderName: string
  setNewFolderOpen: Dispatch<SetStateAction<boolean>>
  setNewFolderName: Dispatch<SetStateAction<string>>
  renameFolderTarget: FolderCrudTarget | null
  renameFolderName: string
  setRenameFolderTarget: Dispatch<SetStateAction<FolderCrudTarget | null>>
  setRenameFolderName: Dispatch<SetStateAction<string>>
  deleteFolderTarget: string | null
  setDeleteFolderTarget: Dispatch<SetStateAction<string | null>>
  openCreateFolder: (parentId?: string | null) => void
  openRenameFolder: (folder: FolderCrudTarget) => void
  openDeleteFolder: (folderId: string) => void
  handleCreateFolderSubmit: (event?: FormEvent) => Promise<void>
  handleRenameFolderSubmit: (event?: FormEvent) => Promise<void>
  handleDeleteFolderConfirm: () => Promise<void>
  createFolderMutation: ReturnType<typeof useCreateFolder>
  updateFolderMutation: ReturnType<typeof useUpdateFolder>
  deleteFolderMutation: ReturnType<typeof useDeleteFolder>
}

export function useFolderCrud(options: UseFolderCrudOptions = {}): FolderCrudController {
  const [newFolderOpen, setNewFolderOpen] = useState(false)
  const [newFolderParentId, setNewFolderParentId] = useState<string | null>(null)
  const [newFolderName, setNewFolderName] = useState("")
  const [renameFolderTarget, setRenameFolderTarget] = useState<FolderCrudTarget | null>(null)
  const [renameFolderName, setRenameFolderName] = useState("")
  const [deleteFolderTarget, setDeleteFolderTarget] = useState<string | null>(null)

  const createFolderMutation = useCreateFolder()
  const updateFolderMutation = useUpdateFolder()
  const deleteFolderMutation = useDeleteFolder()

  const openCreateFolder = (parentId: string | null = null) => {
    setNewFolderParentId(parentId)
    setNewFolderName("")
    setNewFolderOpen(true)
  }

  const openRenameFolder = (folder: FolderCrudTarget) => {
    setRenameFolderTarget({ id: folder.id, name: folder.name })
    setRenameFolderName(folder.name)
  }

  const openDeleteFolder = (folderId: string) => {
    setDeleteFolderTarget(folderId)
  }

  const handleCreateFolderSubmit = async (event?: FormEvent) => {
    event?.preventDefault()
    const name = newFolderName.trim()
    if (!name) return

    const parentId = newFolderParentId
    try {
      const created = await createFolderMutation.mutateAsync({ name, parentId })
      options.onCreated?.(created, parentId)
      setNewFolderOpen(false)
      setNewFolderName("")
      setNewFolderParentId(null)
    } catch {
      // Toast handled by hook
    }
  }

  const handleRenameFolderSubmit = async (event?: FormEvent) => {
    event?.preventDefault()
    const name = renameFolderName.trim()
    if (!renameFolderTarget || !name) return

    try {
      await updateFolderMutation.mutateAsync({
        id: renameFolderTarget.id,
        input: { name },
      })
      setRenameFolderTarget(null)
      setRenameFolderName("")
    } catch {
      // Toast handled by hook
    }
  }

  const handleDeleteFolderConfirm = async () => {
    const folderId = deleteFolderTarget
    if (!folderId) return

    try {
      await deleteFolderMutation.mutateAsync({ id: folderId, action: "move_to_root" })
      setDeleteFolderTarget(null)
      options.onDeleted?.(folderId)
    } catch {
      // Toast handled by hook
    }
  }

  return {
    newFolderOpen,
    newFolderParentId,
    newFolderName,
    setNewFolderOpen,
    setNewFolderName,
    renameFolderTarget,
    renameFolderName,
    setRenameFolderTarget,
    setRenameFolderName,
    deleteFolderTarget,
    setDeleteFolderTarget,
    openCreateFolder,
    openRenameFolder,
    openDeleteFolder,
    handleCreateFolderSubmit,
    handleRenameFolderSubmit,
    handleDeleteFolderConfirm,
    createFolderMutation,
    updateFolderMutation,
    deleteFolderMutation,
  }
}

export function FolderCrudDialogs({ controller }: { controller: FolderCrudController }) {
  return (
    <>
      <Dialog open={controller.newFolderOpen} onOpenChange={controller.setNewFolderOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{controller.newFolderParentId ? "Create subfolder" : "Create new folder"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={controller.handleCreateFolderSubmit} className="space-y-4 pt-2">
            <Input
              value={controller.newFolderName}
              onChange={(event) => controller.setNewFolderName(event.target.value)}
              placeholder="Folder name"
              autoFocus
              className="h-9 text-sm"
            />
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => controller.setNewFolderOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={!controller.newFolderName.trim() || controller.createFolderMutation.isPending}
              >
                {controller.createFolderMutation.isPending ? "Creating…" : "Create folder"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={controller.renameFolderTarget !== null}
        onOpenChange={(open) => { if (!open) controller.setRenameFolderTarget(null) }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rename folder</DialogTitle>
          </DialogHeader>
          <form onSubmit={controller.handleRenameFolderSubmit} className="space-y-4 pt-2">
            <Input
              value={controller.renameFolderName}
              onChange={(event) => controller.setRenameFolderName(event.target.value)}
              placeholder="Folder name"
              autoFocus
              className="h-9 text-sm"
            />
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => controller.setRenameFolderTarget(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={!controller.renameFolderName.trim() || controller.updateFolderMutation.isPending}
              >
                {controller.updateFolderMutation.isPending ? "Saving…" : "Save"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={controller.deleteFolderTarget !== null}
        onOpenChange={(open) => { if (!open) controller.setDeleteFolderTarget(null) }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete folder</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete this folder? Any documents inside will be moved to the parent directory.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => controller.setDeleteFolderTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={controller.handleDeleteFolderConfirm}
              disabled={controller.deleteFolderMutation.isPending}
            >
              {controller.deleteFolderMutation.isPending ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
