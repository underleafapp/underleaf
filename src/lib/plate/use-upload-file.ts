import * as React from 'react';

import { UploadError, uploadWithRetry } from '@/lib/upload-service';
import { useUploadStore } from '@/lib/upload-store';
import { isHeicFile } from '@/lib/image-compression';
import { useDocumentStore } from '@/editor/document/store';
import { toast } from 'sonner';

export interface UploadedFile {
  url: string
  name: string
  type: string
  size: number
}

interface UseUploadFileResult {
  isUploading: boolean
  progress: number
  uploadedFile?: UploadedFile
  uploadingFile?: File
  uploadFile: (file: File) => void
  error?: string
}

function isAbortError(error: unknown): boolean {
  return !!error && typeof error === 'object' && (error as { name?: unknown }).name === 'AbortError'
}

function uploadErrorMessage(error: unknown): string {
  if (error instanceof UploadError) {
    if (error.code === 'UPLOAD_TOO_LARGE') return 'Image is too large to upload.'
    if (error.code === 'UPLOAD_UNSUPPORTED') return error.message || 'This image format is not supported.'
    // The app says why it refused the picture (its size, a format a PDF can't show, bytes that are no picture).
    if (error.status === undefined && error.message && !/^Network error|timed out/i.test(error.message)) return error.message
  }
  return 'Image upload failed. Please try again.'
}

export function useUploadFile(uploadKey?: string): UseUploadFileResult {
  const [isUploading, setIsUploading] = React.useState(false)
  const [progress, setProgress] = React.useState(0)
  const [uploadedFile, setUploadedFile] = React.useState<UploadedFile>()
  const [uploadingFile, setUploadingFile] = React.useState<File>()
  const [error, setError] = React.useState<string>()
  const controllerRef = React.useRef<AbortController | null>(null)
  const activeUploadIdRef = React.useRef<string | null>(null)
  const activeRequestIdRef = React.useRef<number | null>(null)
  const requestSequenceRef = React.useRef(0)
  const mountedRef = React.useRef(true)
  const startUpload = useUploadStore((s) => s.startUpload)
  const setUploadStatus = useUploadStore((s) => s.setStatus)
  const setUploadProgress = useUploadStore((s) => s.setProgress)
  const removeUpload = useUploadStore((s) => s.removeUpload)

  React.useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      activeRequestIdRef.current = null
      controllerRef.current?.abort()
      if (activeUploadIdRef.current) removeUpload(activeUploadIdRef.current)
    }
  }, [removeUpload])

  const uploadFile = React.useCallback((file: File) => {
    if (!file || !(file.type.startsWith('image/') || isHeicFile(file))) {
      const message = 'Only image files are supported here.'
      setError(message)
      toast.error(message)
      return
    }
    controllerRef.current?.abort()
    const uploadId = uploadKey || crypto.randomUUID()
    const requestId = ++requestSequenceRef.current
    activeUploadIdRef.current = uploadId
    activeRequestIdRef.current = requestId
    const controller = new AbortController()
    controllerRef.current = controller
    startUpload(uploadId, 'draft-image')
    setUploadStatus(uploadId, 'compressing')
    setUploadingFile(file)
    setIsUploading(true)
    setUploadedFile(undefined)
    setProgress(0)
    setError(undefined)

    // Document identity is owned by the editor store. Reading the route here
    // made uploads race navigation and kept a second draft-selection path.
    const draftId = useDocumentStore.getState().id
    const uploadType = draftId ? 'draft-image' : 'chat-image'

    const upload = uploadWithRetry(crypto.randomUUID(), file, {
      type: uploadType,
      draftId: draftId || undefined,
      signal: controller.signal,
      compress: true,
      onProgress: (pct) => {
        if (activeRequestIdRef.current !== requestId) return
        setUploadProgress(uploadId, pct)
        setProgress(pct)
      },
    })
    void upload.then((result) => {
      if (!mountedRef.current || activeRequestIdRef.current !== requestId) return
      setProgress(100)
      setUploadedFile({
        url: result.url,
        name: file.name,
        type: result.contentType,
        size: file.size,
      })
      setIsUploading(false)
      setUploadStatus(uploadId, 'done')
    }).catch((err: unknown) => {
      if (!mountedRef.current || activeRequestIdRef.current !== requestId) return
      if (isAbortError(err)) {
        setIsUploading(false)
        return
      }
      const message = uploadErrorMessage(err)
      setError(message)
      setUploadStatus(uploadId, 'error', message)
      toast.error(message)
      setIsUploading(false)
    })
  }, [setUploadProgress, setUploadStatus, startUpload, uploadKey])

  return { isUploading, progress, uploadedFile, uploadingFile, uploadFile, error }
}
