import * as React from 'react';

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

// Client-side stand-in for the future asset pipeline: reads the file to a
// data URL so inserted media render immediately. Replaced when document V2
// persistence lands the real asset store.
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

    const reader = new FileReader()
    reader.onprogress = (event) => {
      if (event.lengthComputable) {
        setProgress(Math.round((event.loaded / event.total) * 100))
      }
    }
    reader.onload = () => {
      setProgress(100)
      setUploadedFile({
        url: String(reader.result),
        name: file.name,
        type: file.type,
        size: file.size,
      })
      setIsUploading(false)
    }
    reader.onerror = () => {
      setIsUploading(false)
    }
    reader.readAsDataURL(file)
  }, [])

  return { isUploading, progress, uploadedFile, uploadingFile, uploadFile }
}
