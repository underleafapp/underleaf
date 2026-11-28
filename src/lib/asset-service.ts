import { safeMediaUrl, type MediaUrlPolicy } from "./media-policy"
import { uploadWithRetry, type UploadOptions, type UploadResult } from "./upload-service"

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
    return uploadWithRetry(id, file, options)
  },
  safeUrl: safeMediaUrl,
})
