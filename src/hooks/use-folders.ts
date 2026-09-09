import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import {
  loadFolders,
  createFolder,
  updateFolder,
  deleteFolder,
  moveDraftsToFolder,
} from "@/lib/folder-storage"
import type { Folder, CreateFolderInput, UpdateFolderInput } from "@/types/folder"
import type { DraftMeta } from "@/editor/document/repository"
import { toast } from "sonner"
import { useDocumentStore } from "@/editor/document/store"
import { useAuthStore } from "@/lib/auth-store"

export const FOLDERS_QUERY_KEY = ["folders"] as const

function useFolderQueryKey() {
  const effectiveUserId = useAuthStore((state) => state.effectiveUserId)
  return [...FOLDERS_QUERY_KEY, effectiveUserId] as const
}

export function useFolders(options?: { enabled?: boolean }) {
  const queryKey = useFolderQueryKey()
  return useQuery({
    queryKey,
    queryFn: loadFolders,
    staleTime: 30_000,
    enabled: options?.enabled ?? true,
  })
}

export function useCreateFolder() {
  const queryClient = useQueryClient()
  const queryKey = useFolderQueryKey()

  return useMutation({
    mutationFn: (input: CreateFolderInput) => createFolder(input),
    onSuccess: (newFolder) => {
      queryClient.setQueryData<Folder[]>(queryKey, (prev = []) => [...prev, newFolder])
      void queryClient.invalidateQueries({ queryKey })
      toast.success(`Folder "${newFolder.name}" created`)
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to create folder")
    },
  })
}

export function useUpdateFolder() {
  const queryClient = useQueryClient()
  const queryKey = useFolderQueryKey()

  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateFolderInput }) => updateFolder(id, input),
    onMutate: async ({ id, input }) => {
      await queryClient.cancelQueries({ queryKey })
      const previousFolders = queryClient.getQueryData<Folder[]>(queryKey)

      queryClient.setQueryData<Folder[]>(queryKey, (prev = []) =>
        prev.map((f) =>
          f.id === id
            ? {
                ...f,
                name: input.name !== undefined ? input.name : f.name,
                parentId: input.parentId !== undefined ? input.parentId : f.parentId,
                color: input.color !== undefined ? input.color : f.color,
                icon: input.icon !== undefined ? input.icon : f.icon,
                updatedAt: Date.now(),
              }
            : f
        )
      )

      return { previousFolders }
    },
    onError: (err, _variables, context) => {
      if (context?.previousFolders) {
        queryClient.setQueryData(queryKey, context.previousFolders)
      }
      toast.error(err instanceof Error ? err.message : "Failed to update folder")
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey })
    },
  })
}

export function useDeleteFolder() {
  const queryClient = useQueryClient()
  const queryKey = useFolderQueryKey()

  return useMutation({
    mutationFn: ({ id, action }: { id: string; action?: "move_to_root" | "move_to_parent" }) =>
      deleteFolder(id, action),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey })
      void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
      toast.success("Folder deleted")
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to delete folder")
    },
  })
}

export function useMoveDraftsToFolder() {
  const queryClient = useQueryClient()
  const folderQueryKey = useFolderQueryKey()

  return useMutation({
    mutationFn: ({ draftIds, folderId }: { draftIds: string[]; folderId: string | null }) =>
      moveDraftsToFolder(draftIds, folderId),
    onMutate: async ({ draftIds, folderId }) => {
      await queryClient.cancelQueries({ queryKey: ["draft-metas"] })
      await queryClient.cancelQueries({ queryKey: folderQueryKey })

      const previousDrafts = queryClient.getQueryData<DraftMeta[]>(["draft-metas"])
      const previousFolders = queryClient.getQueryData<Folder[]>(folderQueryKey)
      const activeDocument = useDocumentStore.getState()
      const activeDocumentWasMoved = draftIds.includes(activeDocument.id)
      const previousActiveFolderId = activeDocument.folderId

      const draftIdSet = new Set(draftIds)

      // Optimistically update drafts list
      queryClient.setQueryData<DraftMeta[]>(["draft-metas"], (prev = []) =>
        prev.map((d) => (draftIdSet.has(d.id) ? { ...d, folderId } : d))
      )

      // Keep the open editor's metadata in sync with the optimistic move.
      // Otherwise its next full-document autosave can write the stale folder
      // id back and silently undo a successful move.
      if (activeDocumentWasMoved && activeDocument.folderId !== folderId) {
        useDocumentStore.getState().setFolderId(folderId)
      }

      return { previousDrafts, previousFolders, activeDocumentWasMoved, previousActiveFolderId }
    },
    onError: (err, _variables, context) => {
      if (context?.previousDrafts) {
        queryClient.setQueryData(["draft-metas"], context.previousDrafts)
      }
      if (context?.previousFolders) {
        queryClient.setQueryData(folderQueryKey, context.previousFolders)
      }
      if (context?.activeDocumentWasMoved) {
        useDocumentStore.getState().setFolderId(context.previousActiveFolderId)
      }
      toast.error(err instanceof Error ? err.message : "Failed to move document(s)")
    },
    onSuccess: (_data, { draftIds, folderId }) => {
      const count = draftIds.length
      const message = folderId
        ? `Moved ${count === 1 ? "document" : `${count} documents`} to folder`
        : `Moved ${count === 1 ? "document" : `${count} documents`} to root`
      toast.success(message)
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
      void queryClient.invalidateQueries({ queryKey: folderQueryKey })
    },
  })
}
