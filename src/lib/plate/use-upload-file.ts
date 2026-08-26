import * as React from 'react';

import { uploadWithRetry } from '@/lib/upload-service';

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
}

export function useUploadFile(): UseUploadFileResult {
  const [isUploading, setIsUploading] = React.useState(false)
  const [progress, setProgress] = React.useState(0)
  const [uploadedFile, setUploadedFile] = React.useState<UploadedFile>()
  const [uploadingFile, setUploadingFile] = React.useState<File>()

  const uploadFile = React.useCallback((file: File) => {
    setUploadingFile(file)
    setIsUploading(true)
    setUploadedFile(undefined)
    setProgress(0)

    const draftId = typeof window === 'undefined'
      ? ''
      : new URLSearchParams(window.location.search).get('draft') ?? ''

    void uploadWithRetry(crypto.randomUUID(), file, {
      type: 'draft-image',
      draftId,
      compress: true,
      onProgress: setProgress,
    }).then((result) => {
      setProgress(100)
      setUploadedFile({
        url: result.url,
        name: file.name,
        type: result.contentType,
        size: file.size,
      })
      setIsUploading(false)
    }).catch(() => {
      setIsUploading(false)
    })
  }, [])

  return { isUploading, progress, uploadedFile, uploadingFile, uploadFile }
}
