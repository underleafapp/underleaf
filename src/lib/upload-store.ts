import { create } from "zustand"
import type { UploadType } from "@/lib/upload-service"

export interface UploadProgress {
  blockId: string
  type: UploadType
  progress: number
  status: "pending" | "uploading" | "compressing" | "done" | "error"
  error?: string
}

interface UploadStore {
  uploads: Record<string, UploadProgress>
  setProgress: (blockId: string, progress: number) => void
  setStatus: (blockId: string, status: UploadProgress["status"], error?: string) => void
  removeUpload: (blockId: string) => void
  clearCompleted: () => void
}

export const useUploadStore = create<UploadStore>((set) => ({
  uploads: {},

  setProgress: (blockId, progress) =>
    set((s) => ({
      uploads: {
        ...s.uploads,
        [blockId]: { ...s.uploads[blockId], progress, status: "uploading" },
      },
    })),

  setStatus: (blockId, status, error) =>
    set((s) => ({
      uploads: {
        ...s.uploads,
        [blockId]: { ...s.uploads[blockId], status, error },
      },
    })),

  removeUpload: (blockId) =>
    set((s) => {
      const { [blockId]: _, ...rest } = s.uploads
      return { uploads: rest }
    }),

  clearCompleted: () =>
    set((s) => {
      const filtered: Record<string, UploadProgress> = {}
      for (const [id, up] of Object.entries(s.uploads)) {
        if (up.status === "uploading" || up.status === "pending") {
          filtered[id] = up
        }
      }
      return { uploads: filtered }
    }),
}))

export function hasUploadingImages(uploads: Record<string, UploadProgress>): boolean {
  return Object.values(uploads).some(
    (u) => u.status === "pending" || u.status === "uploading" || u.status === "compressing",
  )
}
