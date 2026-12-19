import { safeMediaUrl, type MediaUrlPolicy } from "./media-policy"
import { servedMarker } from "./served-app"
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
  readDocumentImage(url: string): Promise<Blob>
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
  async readDocumentImage(url: string) {
    const safeUrl = safeMediaUrl(url)
    if (!safeUrl || /^(?:https?:|data:)/i.test(safeUrl)) throw new Error("Expected a local image.")
    const served = servedMarker()
    const response = await fetch(safeUrl, {
      redirect: "error",
      headers: served && !safeUrl.startsWith("blob:") ? { "x-underleaf-key": served.key } : undefined,
    })
    if (!response.ok) throw new Error(`Could not read the image ${url}.`)
    const blob = await response.blob()
    if (!blob.type.startsWith("image/")) throw new Error(`Could not read the image ${url}.`)
    return blob
  },
})
