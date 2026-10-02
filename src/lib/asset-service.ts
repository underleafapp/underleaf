import { safeMediaUrl, type MediaUrlPolicy } from "./media-policy"
import { uploadWithRetry, type UploadOptions, type UploadResult } from "./upload-service"
import { isDesktop } from "./desktop-env"
import { blobDataUrl } from "./durable-document-assets"

/** Durable asset returned by the single import/export asset boundary. */
export interface Asset {
  readonly id: string
  readonly url: string
  readonly contentType: string
  readonly key: string
}

export interface AssetService {
  upload(id: string, file: File, options: UploadOptions): Promise<UploadResult>
  safeUrl(value: unknown, policy?: MediaUrlPolicy): string | undefined
}

/**
 * Product-owned asset capability. Importers and renderers can share this
 * boundary without knowing which upload transport or URL policy is active.
 */
export const assetService: AssetService = Object.freeze({
  upload: async (id: string, file: File, options: UploadOptions): Promise<UploadResult> => {
    if (isDesktop() && options.type === "draft-image") {
      const url = await blobDataUrl(file, options.signal)
      options.onProgress?.(100)
      return { url, contentType: file.type, key: id }
    }
    return uploadWithRetry(id, file, options)
  },
  safeUrl: safeMediaUrl,
})
