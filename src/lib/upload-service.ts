import { getApiUrl } from "@/lib/api-url"
import { desktopApp } from "@/lib/desktop-app"
import { desktopPaths } from "@/features/desktop-editor/desktop-session"
import { isBrowserEditor, isLocalMode } from "@/lib/product-mode"
import { compressImage, isHeicFile, HEIC_UNSUPPORTED_MESSAGE, type CompressOptions } from "@/lib/image-compression"
import { UploadDomainError, type UploadErrorCode } from "@/contracts/errors"

export type UploadType = "draft-image" | "chat-image" | "chat-attachment"

export interface UploadResult {
  url: string
  contentType: string
  key: string
}

function parseUploadResult(value: unknown): UploadResult | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const body = value as Record<string, unknown>
  return typeof body.url === "string" && body.url.length > 0
    && typeof body.contentType === "string" && body.contentType.length > 0
    && typeof body.key === "string" && body.key.length > 0
    ? { url: body.url, contentType: body.contentType, key: body.key }
    : null
}

export interface UploadOptions {
  type: UploadType
  signal?: AbortSignal
  onProgress?: (pct: number) => void
  draftId?: string
  compress?: boolean | CompressOptions
  timeoutMs?: number
}

export class UploadError extends UploadDomainError {
  constructor(message: string, public readonly status?: number, public readonly cause?: unknown) {
    const code: UploadErrorCode = status === 413
      ? "UPLOAD_TOO_LARGE"
      : status === 415
        ? "UPLOAD_UNSUPPORTED"
        : message.toLowerCase().includes("abort")
          ? "UPLOAD_ABORTED"
          : "UPLOAD_FAILED"
    super(code, message, { status, cause, retryable: status === 429 || (status !== undefined && status >= 500) })
    this.name = "UploadError"
  }
}

const DEFAULT_TIMEOUT_MS = 60_000

function isAbortLike(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError"
    || !!err && typeof err === "object" && (err as { name?: unknown }).name === "AbortError"
}

// Only network errors, 429 (rate limit), and 5xx are worth retrying.
// Other 4xx responses are client/request failures and retrying the same
// upload cannot make them succeed.
function isRetryableError(err: unknown): boolean {
  if (err instanceof UploadError && err.status != null) {
    return err.status === 429 || err.status >= 500
  }
  return true
}

function heicMimeType(file: File): string {
  if (/^image\/hei[cf]/i.test(file.type)) return file.type.toLowerCase()
  return /\.heif$/i.test(file.name) ? "image/heif" : "image/heic"
}

function jpegName(name: string): string {
  return `${name.replace(/\.[^.]+$/, "") || "image"}.jpg`
}

/** Asks the local server (which ships a HEIC decoder) for a JPEG copy. */
async function convertHeicOnServer(file: File, signal?: AbortSignal): Promise<File> {
  const response = await fetch(getApiUrl("/api/local/convert-image"), {
    method: "POST",
    headers: { "Content-Type": heicMimeType(file), "x-filename": encodeURIComponent(file.name) },
    body: file,
    credentials: "same-origin",
    signal,
  })
  if (!response.ok) throw new Error(HEIC_UNSUPPORTED_MESSAGE)
  return new File([await response.blob()], jpegName(file.name), { type: "image/jpeg" })
}

/**
 * HEIC/HEIF photos (the iPhone default) as JPEG, so a document never stores an
 * image Chromium can't show. Safari decodes HEIC itself; elsewhere the local
 * server converts it. Other files pass through untouched.
 */
export async function convertHeicToJpeg(file: File, signal?: AbortSignal): Promise<File> {
  if (!isHeicFile(file)) return file
  try {
    const jpeg = await compressImage(file, { format: "image/jpeg", quality: 0.9, strict: true, keepWhenLarger: true })
    if (jpeg.type === "image/jpeg") return new File([jpeg], jpegName(file.name), { type: "image/jpeg" })
  } catch {
    // This browser can't decode HEIC; fall back to the local server.
  }
  if (!isLocalMode()) throw new Error(HEIC_UNSUPPORTED_MESSAGE)
  return convertHeicOnServer(file, signal)
}

async function compressBeforeUpload(file: File, opts: UploadOptions): Promise<File> {
  if (isHeicFile(file)) {
    // Raw HEIC never reaches storage: browsers other than Safari and the
    // print view can't render it.
    try {
      file = await convertHeicToJpeg(file, opts.signal)
    } catch (err) {
      if (isAbortLike(err)) throw err
      throw new UploadError(HEIC_UNSUPPORTED_MESSAGE, 415, err)
    }
  }
  if (!opts.compress || !file.type.startsWith("image/")) return file
  if (file.type === "image/svg+xml" || file.type === "image/gif") return file
  if (file.size < 100 * 1024) return file

  const compressOpts: CompressOptions = typeof opts.compress === "object" ? opts.compress : {
    maxWidth: 2000,
    quality: 0.7,
  }
  return compressImage(file, compressOpts)
}

function buildHeaders(type: UploadType, file: File, draftId?: string): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": file.type || "application/octet-stream",
    "x-upload-type": type,
    "x-filename": encodeURIComponent(file.name),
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
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<Response> {
  if (!onProgress && !signal) {
    const controller = new AbortController()
    let requestSignal: AbortSignal | undefined
    try {
      // Some fetch interceptors (notably the Node/MSW bridge) reject a
      // cross-realm AbortSignal. Keep the timeout fallback there while using
      // native cancellation in browsers.
      if (typeof Request === "function") {
        new Request(url, { signal: controller.signal })
        requestSignal = controller.signal
      }
    } catch {
      requestSignal = undefined
    }
    return new Promise<Response>((resolve, reject) => {
      let settled = false
      let timedOut = false
      const timeout = setTimeout(() => {
        timedOut = true
        if (requestSignal) controller.abort()
        settled = true
        reject(new UploadError(`Upload timed out after ${timeoutMs / 1000}s`))
      }, timeoutMs)
      fetch(url, { method: "PUT", headers, body, credentials: "same-origin", ...(requestSignal ? { signal: requestSignal } : {}) })
        .then((res) => {
          clearTimeout(timeout)
          if (settled) return
          settled = true
          resolve(res)
        })
        .catch((err) => {
          clearTimeout(timeout)
          if (settled) return
          settled = true
          reject(isAbortLike(err) && timedOut
            ? new UploadError(`Upload timed out after ${timeoutMs / 1000}s`, undefined, err)
            : err)
        })
    })
  }

  return new Promise((resolve, reject) => {
    let settled = false
    const succeed = (response: Response) => {
      if (settled) return
      settled = true
      resolve(response)
    }
    const fail = (error: unknown) => {
      if (settled) return
      settled = true
      reject(error)
    }
    const xhr = new XMLHttpRequest()
    xhr.open("PUT", url)
    xhr.timeout = timeoutMs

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
      // XHR uses status 0 when the request never received an HTTP response
      // (for example a DNS failure or a blocked CORS request). `Response`
      // rejects status 0, so handle it before constructing the wrapper or the
      // callback would throw and leave the upload promise pending forever.
      if (xhr.status === 0) {
        fail(new UploadError("Network error"))
        return
      }
      try {
        const resp = new Response(xhr.responseText, {
          status: xhr.status,
          statusText: xhr.statusText,
          headers: { "Content-Type": xhr.getResponseHeader("Content-Type") ?? "" },
        })
        succeed(resp)
      } catch (error) {
        fail(new UploadError("Upload response could not be read", xhr.status, error))
      }
    }

    xhr.onerror = () => fail(new UploadError("Network error"))
    xhr.onabort = () => fail(new DOMException("Upload aborted", "AbortError"))
    xhr.ontimeout = () => fail(new UploadError(`Upload timed out after ${timeoutMs / 1000}s`))

    if (signal) {
      if (signal.aborted) {
        fail(new DOMException("Upload aborted", "AbortError"))
        return
      }
      signal.addEventListener("abort", () => xhr.abort(), { once: true })
    }

    xhr.send(body)
  })
}

/** Largest file the browser editor keeps inline in its draft. */
const INLINE_UPLOAD_MAX_BYTES = 10 * 1024 * 1024

/**
 * The browser editor has no server to upload to: the file is kept in the
 * draft as a data URL. Images are always scaled down first.
 */
async function inlineUpload(key: string, file: File, options: UploadOptions): Promise<UploadResult> {
  const processed = await compressBeforeUpload(file, { ...options, compress: options.compress || true })
  if (processed.size > INLINE_UPLOAD_MAX_BYTES) {
    throw new UploadError("Files over 10 MB need the Underleaf app", 413)
  }
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new UploadError("The file could not be read", undefined, reader.error))
    reader.readAsDataURL(processed)
  })
  if (options.signal?.aborted) throw new DOMException("Upload aborted", "AbortError")
  options.onProgress?.(100)
  return { url, contentType: processed.type || "application/octet-stream", key }
}

export async function uploadBlob(
  key: string,
  file: File,
  options: UploadOptions,
): Promise<UploadResult> {
  if (options.signal?.aborted) {
    throw new DOMException("Upload aborted", "AbortError")
  }

  if (isBrowserEditor()) return inlineUpload(key, file, options)

  const processed = await compressBeforeUpload(file, options)
  // In the desktop app the image is stored beside the document by the app itself.
  const desktop = desktopApp()?.editor
  const documentPath = options.draftId ? desktopPaths.get(options.draftId) : undefined
  if (desktop && documentPath) {
    try {
      const result = await desktop.upload(documentPath, key, processed.type || "application/octet-stream", await processed.arrayBuffer())
      options.onProgress?.(100)
      return result
    } catch (err) {
      throw new UploadError(typeof err === "string" ? err : err instanceof Error ? err.message : "The image could not be added", undefined, err)
    }
  }
  const headers = buildHeaders(options.type, processed, options.draftId)
  const url = getApiUrl(`/api/uploads/${key}`)

  let res: Response
  try {
    res = await putWithProgress(url, processed, headers, options.onProgress, options.signal, options.timeoutMs)
  } catch (err) {
    if (isAbortLike(err)) {
      throw err
    }
    if (err instanceof UploadError) {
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
      const body: unknown = await res.json()
      if (body && typeof body === "object" && !Array.isArray(body)) {
        const record = body as Record<string, unknown>
        if (typeof record.error === "string") errorMessage = record.error
      }
    } catch {}
    throw new UploadError(errorMessage, res.status)
  }

  let data: UploadResult | null
  try {
    data = parseUploadResult(await res.json())
  } catch (error) {
    throw new UploadError("Upload returned an invalid response", res.status, error)
  }
  if (!data) {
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
      if (isAbortLike(err)) {
        throw err
      }
      if (!isRetryableError(err)) {
        throw err
      }
      lastError = err
      if (attempt < maxRetries) {
        await new Promise<void>((resolve, reject) => {
          if (options.signal?.aborted) {
            reject(new DOMException("Upload aborted", "AbortError"))
            return
          }
          let timer: ReturnType<typeof setTimeout>
          const onAbort = () => {
            clearTimeout(timer)
            reject(new DOMException("Upload aborted", "AbortError"))
          }
          timer = setTimeout(() => {
            options.signal?.removeEventListener("abort", onAbort)
            resolve()
          }, (attempt + 1) * 1000)
          options.signal?.addEventListener("abort", onAbort, { once: true })
        })
      }
    }
  }
  throw lastError
}

export function getUploadUrl(key: string): string {
  return getApiUrl(`/api/uploads/${key}`)
}
