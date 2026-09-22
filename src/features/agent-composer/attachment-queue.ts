import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { assertImageDecodable } from "@/lib/image-compression"
import { isImageFile } from "@/lib/validation"
import { friendlyUploadError } from "@/lib/agent-errors"
import type { ComposerAttachment } from "./composer-reducer"

export const MAX_ATTACHMENTS = 10
export const MAX_FILE_SIZE = 8 * 1024 * 1024

export interface UploadAttachmentResult {
  url: string
  contentType?: string
  size?: number
}

export type InputAttachment = ComposerAttachment

export interface QueuedAttachment {
  id: string
  file: File
  status: "ready" | "uploading" | "error"
  uploadProgress?: number
  uploadedUrl?: string
  uploadedContentType?: string
  uploadedSize?: number
  uploadError?: string
}

export type UploadAttachment = (
  file: File,
  attachmentId: string,
  onProgress?: (pct: number) => void,
) => Promise<string | UploadAttachmentResult>

export interface AttachmentQueueOptions {
  disabled?: boolean
  userPlan?: string
  onAuthRequired?: () => void
  onUploadAttachment?: UploadAttachment
  onUploadImage?: (file: File, attachmentId: string, onProgress?: (pct: number) => void) => Promise<string>
}

export interface AttachmentQueue {
  attachments: QueuedAttachment[]
  isAddingFiles: boolean
  fileError: string | null
  reportFileError: (message: string) => void
  clearFileError: () => void
  addFiles: (files: File[]) => Promise<void>
  removeAttachment: (id: string) => void
  uploadAttachment: (attachment: QueuedAttachment) => Promise<void>
  reset: () => void
}

export function toInputAttachment(attachment: QueuedAttachment): InputAttachment | null {
  if (attachment.status !== "ready" || !attachment.uploadedUrl || attachment.uploadedUrl.startsWith("blob:")) return null
  const rawType = attachment.uploadedContentType || attachment.file.type
  return {
    id: attachment.id,
    filename: attachment.file.name,
    preview: attachment.uploadedUrl,
    contentType: rawType === "image/heic" || rawType === "image/heif" ? "image/jpeg" : rawType,
  }
}

export function toInputAttachments(attachments: QueuedAttachment[]): InputAttachment[] {
  return attachments.flatMap((attachment) => {
    const result = toInputAttachment(attachment)
    return result ? [result] : []
  })
}

export function useAttachmentQueue({
  disabled = false,
  userPlan,
  onAuthRequired,
  onUploadAttachment,
  onUploadImage,
}: AttachmentQueueOptions = {}): AttachmentQueue {
  const [attachments, setAttachments] = useState<QueuedAttachment[]>([])
  const [isAddingFiles, setIsAddingFiles] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)
  const attachmentsCountRef = useRef(0)
  const uploadHandlerRef = useRef<UploadAttachment | undefined>(onUploadAttachment ?? onUploadImage)

  useEffect(() => {
    uploadHandlerRef.current = onUploadAttachment ?? onUploadImage
  }, [onUploadAttachment, onUploadImage])

  const removeAttachment = (id: string) => {
    setAttachments((previous) => {
      const removed = previous.some((attachment) => attachment.id === id)
      if (removed) attachmentsCountRef.current = Math.max(0, attachmentsCountRef.current - 1)
      return previous.filter((attachment) => attachment.id !== id)
    })
  }

  const uploadAttachment = async (attachment: QueuedAttachment) => {
    const upload = uploadHandlerRef.current
    if (!upload) return
    setAttachments((previous) => previous.map((current) => current.id === attachment.id
      ? { ...current, status: "uploading", uploadProgress: 0, uploadError: undefined }
      : current,
    ))
    try {
      const result = await upload(attachment.file, attachment.id, (pct) => {
        setAttachments((previous) => previous.map((current) => current.id === attachment.id
          ? { ...current, uploadProgress: pct }
          : current,
        ))
      })
      const url = typeof result === "string" ? result : result.url
      const contentType = typeof result === "object" ? result.contentType : undefined
      const size = typeof result === "object" ? result.size : undefined
      if (!url || url.startsWith("blob:")) throw new Error("The upload did not return a durable image URL")
      setAttachments((previous) => previous.map((current) => current.id === attachment.id
        ? { ...current, status: "ready", uploadProgress: undefined, uploadedUrl: url, uploadedContentType: contentType, uploadedSize: size }
        : current,
      ))
    } catch (error) {
      setAttachments((previous) => previous.map((current) => current.id === attachment.id
        ? {
            ...current,
            status: "error",
            uploadProgress: undefined,
            uploadError: friendlyUploadError(error),
          }
        : current,
      ))
    }
  }

  const addFiles = async (files: File[]) => {
    if (files.length === 0 || disabled) return
    if (userPlan === "anonymous") {
      onAuthRequired?.()
      return
    }

    const unsupported = files.filter((file) => !isImageFile(file) && file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf"))
    if (unsupported.length > 0) {
      const message = `Unsupported file type: ${unsupported.map((file) => file.name).join(", ")}. Use an image or PDF.`
      setFileError(message)
      toast.error(message)
    }
    const supportedFiles = files.filter((file) => isImageFile(file) || file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf"))
    const oversized = supportedFiles.filter((file) => file.size > MAX_FILE_SIZE)
    if (oversized.length > 0) {
      const message = `File(s) too large (max 8MB): ${oversized.map((file) => file.name).join(", ")}`
      setFileError(message)
      toast.error(message)
    }
    const validFiles = supportedFiles.filter((file) => file.size <= MAX_FILE_SIZE)
    if (validFiles.length === 0) return

    const availableSlots = MAX_ATTACHMENTS - attachmentsCountRef.current
    if (availableSlots <= 0) {
      const message = `Too many files: max ${MAX_ATTACHMENTS}, have ${attachmentsCountRef.current}`
      setFileError(message)
      toast.error(message)
      return
    }

    const filesToProcess = validFiles.slice(0, availableSlots)
    if (validFiles.length > availableSlots) {
      const message = `Only ${availableSlots} file(s) could be added (max ${MAX_ATTACHMENTS})`
      setFileError(message)
      toast.error(message)
    }

    attachmentsCountRef.current += filesToProcess.length
    setIsAddingFiles(true)
    try {
      const decodableFiles: File[] = []
      for (const file of filesToProcess) {
        try {
          if (isImageFile(file)) await assertImageDecodable(file)
          decodableFiles.push(file)
        } catch (error) {
          attachmentsCountRef.current = Math.max(0, attachmentsCountRef.current - 1)
          const message = error instanceof Error && error.message
            ? error.message
            : "This file couldn't be opened in your browser."
          setFileError(message)
          toast.error(message)
        }
      }
      if (decodableFiles.length === 0) return

      const newAttachments = decodableFiles.map((file): QueuedAttachment => ({
        id: crypto.randomUUID(),
        file,
        status: "ready",
      }))
      setAttachments((previous) => [...previous, ...newAttachments])
      for (const attachment of newAttachments) void uploadAttachment(attachment)
    } finally {
      setIsAddingFiles(false)
    }
  }

  return {
    attachments,
    isAddingFiles,
    fileError,
    reportFileError: (message) => {
      setFileError(message)
      toast.error(message)
    },
    clearFileError: () => setFileError(null),
    addFiles,
    removeAttachment,
    uploadAttachment,
    reset: () => {
      attachmentsCountRef.current = 0
      setAttachments([])
      setFileError(null)
    },
  }
}
