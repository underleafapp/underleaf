import { create } from "zustand"

export interface UploadProgress {
  blockId: string
  progress: number
  status: "pending" | "uploading" | "compressing" | "done" | "error"
  error?: string
}

interface UploadStore {
  uploads: Record<string, UploadProgress>
  startUpload: (blockId: string) => void
  setProgress: (blockId: string, progress: number) => void
  setStatus: (blockId: string, status: UploadProgress["status"], error?: string) => void
  removeUpload: (blockId: string) => void
}

export const useUploadStore = create<UploadStore>((set) => ({
  uploads: {},

  startUpload: (blockId) =>
    set((s) => ({
      uploads: {
        ...s.uploads,
        [blockId]: { blockId, progress: 0, status: "pending" },
      },
    })),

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
}))

export function hasUploadingImages(uploads: Record<string, UploadProgress>): boolean {
  return Object.values(uploads).some(
    (u) => u.status === "pending" || u.status === "uploading" || u.status === "compressing",
  )
}
