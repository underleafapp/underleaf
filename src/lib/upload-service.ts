import { getApiUrl } from "@/lib/api-url"
import { useAuthStore } from "@/lib/auth-store"
import { compressImage, ensureDecodableImage, type CompressOptions } from "@/lib/image-compression"

export type UploadType = "draft-image" | "chat-image"

export interface UploadResult {
  url: string
  contentType: string
  key: string
}

export interface UploadOptions {
  type: UploadType
  signal?: AbortSignal
  onProgress?: (pct: number) => void
  draftId?: string
  compress?: boolean | CompressOptions
}

export class UploadError extends Error {
  constructor(message: string, public readonly status?: number, public readonly cause?: unknown) {
    super(message)
    this.name = "UploadError"
  }
}

/**
 * Raised when an image cannot be made uploadable (e.g. HEIC in a browser
 * without native HEVC support). Retrying cannot succeed, so uploadWithRetry
 * skips it.
 */
export class UnsupportedImageError extends UploadError {
  constructor(message: string, cause?: unknown) {
    super(message, undefined, cause)
    this.name = "UnsupportedImageError"
  }
}

// These statuses are permanent — retrying will always fail. Only network
// errors, 429 (rate limit), and 5xx are worth retrying.
const PERMANENT_STATUSES = new Set([400, 401, 403, 404, 409, 413, 415])

function isRetryableError(err: unknown): boolean {
  if (err instanceof UnsupportedImageError) return false
  if (err instanceof UploadError && err.status != null) {
    return !PERMANENT_STATUSES.has(err.status)
  }
  return true
}

async function compressBeforeUpload(file: File, opts: UploadOptions): Promise<File> {
  if (!opts.compress) return file
  if (file.type === "image/svg+xml" || file.type === "image/gif") return file
  if (file.size < 100 * 1024) return file

  const compressOpts: CompressOptions = typeof opts.compress === "object" ? opts.compress : {
    maxWidth: 2000,
    quality: 0.7,
  }

  try {
    const compressed = await compressImage(file, compressOpts)
    return compressed
  } catch {
    return file
  }
}

function buildHeaders(type: UploadType, file: File, draftId?: string): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": file.type || "application/octet-stream",
    "x-user-id": useAuthStore.getState().effectiveUserId,
    "x-upload-type": type,
    "x-filename": file.name,
  }
  if (type === "draft-image" && draftId) {
    headers["x-draft-id"] = draftId
  }
  return headers
}

async function putWithProgress(
  url: string,
  body: Blob,
  headers: Record<string, string>,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal,
): Promise<Response> {
  if (!onProgress && !signal) {
    return fetch(url, { method: "PUT", headers, body, credentials: "same-origin" })
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open("PUT", url)

    for (const [key, value] of Object.entries(headers)) {
      xhr.setRequestHeader(key, value)
    }
    xhr.withCredentials = true

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) {
        onProgress(Math.round((e.loaded / e.total) * 100))
      }
    }

    xhr.onload = () => {
      const resp = new Response(xhr.responseText, {
        status: xhr.status,
        statusText: xhr.statusText,
        headers: { "Content-Type": xhr.getResponseHeader("Content-Type") ?? "" },
      })
      resolve(resp)
    }

    xhr.onerror = () => reject(new UploadError("Network error"))
    xhr.onabort = () => reject(new DOMException("Upload aborted", "AbortError"))

    if (signal) {
      if (signal.aborted) {
        xhr.abort()
        return
      }
      signal.addEventListener("abort", () => xhr.abort(), { once: true })
    }

    xhr.send(body)
  })
}

export async function uploadBlob(
  key: string,
  file: File,
  options: UploadOptions,
): Promise<UploadResult> {
  if (options.signal?.aborted) {
    throw new DOMException("Upload aborted", "AbortError")
  }

  let decodable: File
  try {
    decodable = await ensureDecodableImage(file)
  } catch (err) {
    const msg = err instanceof Error && err.message
      ? err.message
      : "This image couldn't be prepared for upload."
    throw new UnsupportedImageError(msg, err)
  }
  const processed = await compressBeforeUpload(decodable, options)
  const headers = buildHeaders(options.type, processed, options.draftId)
  const url = getApiUrl(`/api/uploads/${key}`)

  let res: Response
  try {
    res = await putWithProgress(url, processed, headers, options.onProgress, options.signal)
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err
    }
    throw new UploadError(
      `Network error uploading file: ${err instanceof Error ? err.message : "Unknown error"}`,
      undefined,
      err,
    )
  }

  if (!res.ok) {
    let errorMessage = `Failed to upload file (${res.status})`
    try {
      const body = await res.json() as Record<string, unknown>
      if (body.error) errorMessage = String(body.error)
    } catch {}
    throw new UploadError(errorMessage, res.status)
  }

  const data = await res.json() as UploadResult
  if (!data.url || typeof data.url !== "string") {
    throw new UploadError("Upload succeeded but no URL returned")
  }

  return data
}

export async function uploadWithRetry(
  key: string,
  file: File,
  options: UploadOptions,
  maxRetries = 2,
): Promise<UploadResult> {
  let lastError: unknown
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await uploadBlob(key, file, options)
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        throw err
      }
      if (!isRetryableError(err)) {
        throw err
      }
      lastError = err
      if (attempt < maxRetries) {
        await new Promise(r => setTimeout(r, (attempt + 1) * 1000))
      }
    }
  }
  throw lastError
}

export function getUploadUrl(key: string): string {
  return getApiUrl(`/api/uploads/${key}`)
}
