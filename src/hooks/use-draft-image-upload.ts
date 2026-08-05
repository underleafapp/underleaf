import { useMutation, useQueryClient } from "@tanstack/react-query"
import { uploadWithRetry, type UploadResult } from "@/lib/upload-service"
import { useUploadStore } from "@/lib/upload-store"
import { useDraftStore } from "@/lib/draft-store"
import { saveDraft as saveDraftStorage } from "@/lib/draft-storage"
import { toast } from "sonner"
import type { Block, ImageBlockData } from "@/types/block"

interface UploadInput {
  blockId: string
  file: File
  draftId: string
}

export function useDraftImageUpload() {
  const queryClient = useQueryClient()
  const setStatus = useUploadStore((s) => s.setStatus)
  const setProgress = useUploadStore((s) => s.setProgress)
  const removeUpload = useUploadStore((s) => s.removeUpload)

  return useMutation<UploadResult, Error, UploadInput>({
    mutationFn: async ({ blockId, file, draftId }) => {
      setStatus(blockId, "compressing")

      const result = await uploadWithRetry(blockId, file, {
        type: "draft-image",
        draftId,
        compress: true,
        onProgress: (pct) => setProgress(blockId, pct),
      })

      return result
    },

    onSuccess: async (result, { blockId, draftId: _draftId }) => {
      const store = useDraftStore.getState()
      const current = store.blocks.find((b) => b.id === blockId && b.type === "image")
      const oldPreview = (current?.data as ImageBlockData | undefined)?.preview
      if (oldPreview && oldPreview.startsWith("blob:")) {
        URL.revokeObjectURL(oldPreview)
      }
      const blocks = store.blocks.map((b) =>
        b.id === blockId && b.type === "image"
          ? { ...b, data: { ...b.data, imageUrl: result.url, contentType: result.contentType, file: null, preview: "" } } as Block
          : b,
      )
      store.setBlocks(blocks)
      setStatus(blockId, "done")
      removeUpload(blockId)
      queryClient.invalidateQueries({ queryKey: ["draft", store.draftId] })
      queryClient.invalidateQueries({ queryKey: ["draft-metas"] })

      const s = useDraftStore.getState()
      try {
        await saveDraftStorage(s.draftId, s.title, s.pdfOptions, s.blocks, s.selectedId, s.template ?? undefined, s.agentSessionId ?? undefined)
        useDraftStore.getState().setSaveStatus("saved")
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to save draft after upload"
        toast.error(msg)
      }
    },

    onError: (err, { blockId }) => {
      setStatus(blockId, "error", err.message)
      toast.error(`Image upload failed: ${err.message}`)
    },

    retry: false,
  })
}

export function useBatchImageUpload() {
  const uploadMutation = useDraftImageUpload()

  const uploadBatch = async (uploads: Array<{ blockId: string; file: File; draftId: string }>) => {
    const results = await Promise.allSettled(
      uploads.map((u) => uploadMutation.mutateAsync(u)),
    )

    const succeeded = results.filter((r) => r.status === "fulfilled").length
    const failed = results.filter((r) => r.status === "rejected").length

    return { succeeded, failed, results }
  }

  return { uploadBatch, isPending: uploadMutation.isPending }
}
