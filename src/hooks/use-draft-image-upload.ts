import { useMutation, useQueryClient } from "@tanstack/react-query"
import { uploadWithRetry, type UploadResult } from "@/lib/upload-service"
import { useUploadStore } from "@/lib/upload-store"
import { useDraftStore } from "@/lib/draft-store"
import { loadDraft, saveDraft as saveDraftStorage } from "@/lib/draft-storage"
import { toast } from "sonner"
import type { Block, ImageBlockData } from "@/types/block"
import { enqueueDraftSave } from "@/lib/draft-save-queue"
import { releasePreviewUrl } from "@/lib/image-preview-lifecycle"
import { useRef } from "react"

interface UploadInput {
  blockId: string
  file: File
  draftId: string
}

function withUploadedImage(blocks: Block[], blockId: string, result: UploadResult): Block[] | null {
  let found = false
  const next = blocks.map((block) => {
    if (block.id !== blockId || block.type !== "image") return block
    found = true
    return {
      ...block,
      data: {
        ...block.data,
        imageUrl: result.url,
        contentType: result.contentType,
        file: null,
        preview: "",
      },
    } as Block
  })
  return found ? next : null
}

export function useDraftImageUpload() {
  const queryClient = useQueryClient()
  const setStatus = useUploadStore((s) => s.setStatus)
  const startUpload = useUploadStore((s) => s.startUpload)
  const setProgress = useUploadStore((s) => s.setProgress)
  const removeUpload = useUploadStore((s) => s.removeUpload)
  const activeUploadByBlock = useRef(new Map<string, symbol>())
  const tokenByInput = useRef(new WeakMap<UploadInput, symbol>())

  return useMutation<UploadResult, Error, UploadInput>({
    mutationFn: async (input) => {
      const { blockId, file, draftId } = input
      const uploadKey = `${draftId}:${blockId}`
      const token = Symbol(uploadKey)
      activeUploadByBlock.current.set(uploadKey, token)
      tokenByInput.current.set(input, token)
      startUpload(blockId, "draft-image")
      setStatus(blockId, "compressing")

      const result = await uploadWithRetry(blockId, file, {
        type: "draft-image",
        draftId,
        compress: true,
        onProgress: (pct) => {
          if (activeUploadByBlock.current.get(uploadKey) === token) setProgress(blockId, pct)
        },
      })

      return result
    },

    onSuccess: async (result, input) => {
      const { blockId, draftId, file } = input
      const uploadKey = `${draftId}:${blockId}`
      const token = tokenByInput.current.get(input)
      if (!token || activeUploadByBlock.current.get(uploadKey) !== token) return
      const store = useDraftStore.getState()
      try {
        if (store.draftId === draftId) {
          const current = store.blocks.find((block) => block.id === blockId && block.type === "image")
          const currentFile = (current?.data as ImageBlockData | undefined)?.file
          if (currentFile instanceof File && currentFile !== file) return
          const blocks = withUploadedImage(store.blocks, blockId, result)
          if (!blocks) return

          const oldPreview = (current?.data as ImageBlockData | undefined)?.preview
          store.setBlocks(blocks)
          releasePreviewUrl(oldPreview)

          const snapshot = useDraftStore.getState()
          const revision = snapshot.globalRevision
          await enqueueDraftSave(draftId, () => saveDraftStorage(
            draftId,
            snapshot.title,
            snapshot.pdfOptions,
            snapshot.blocks,
            snapshot.selectedId,
            snapshot.template ?? undefined,
            snapshot.agentSessionId ?? undefined,
            undefined,
            snapshot.variables,
          ))
          const latest = useDraftStore.getState()
          if (latest.draftId === draftId) {
            latest.markSaved(revision)
            latest.setSaveStatus("saved")
          }
        } else {
          // The upload belongs to a document that is no longer open. Serialize
          // behind any pending save, then patch the latest persisted snapshot;
          // never apply the result to whichever draft happens to be current.
          await enqueueDraftSave(draftId, async () => {
            const origin = await loadDraft(draftId)
            if (!origin) return
            const blocks = withUploadedImage(origin.blocks, blockId, result)
            if (!blocks) return
            await saveDraftStorage(
              draftId,
              origin.title,
              origin.pdfOptions,
              blocks,
              origin.selectedId,
              origin.template,
              origin.agentSessionId,
              undefined,
              origin.variables,
            )
          })
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to save draft after upload"
        toast.error(msg)
      } finally {
        if (activeUploadByBlock.current.get(uploadKey) === token) {
          activeUploadByBlock.current.delete(uploadKey)
          tokenByInput.current.delete(input)
          setStatus(blockId, "done")
          removeUpload(blockId)
          queryClient.invalidateQueries({ queryKey: ["draft", draftId] })
          queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
        }
      }
    },

    onError: (err, input) => {
      const { blockId, draftId } = input
      const uploadKey = `${draftId}:${blockId}`
      const token = tokenByInput.current.get(input)
      if (!token || activeUploadByBlock.current.get(uploadKey) !== token) return
      activeUploadByBlock.current.delete(uploadKey)
      tokenByInput.current.delete(input)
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
