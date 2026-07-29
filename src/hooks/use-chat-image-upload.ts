import { useMutation } from "@tanstack/react-query"
import { uploadWithRetry, type UploadResult } from "@/lib/upload-service"

interface ChatUploadInput {
  file: File
  attachmentId: string
}

export function useChatImageUpload() {
  return useMutation<UploadResult, Error, ChatUploadInput>({
    mutationFn: async ({ file, attachmentId }) => {
      return uploadWithRetry(attachmentId, file, {
        type: "chat-image",
        compress: false,
      })
    },

    retry: 2,
    retryDelay: (attempt) => (attempt + 1) * 1000,
  })
}
