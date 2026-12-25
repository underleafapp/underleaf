import { desktopApp } from "@/lib/desktop-app"
import { desktopPaths } from "@/features/desktop-editor/desktop-session"
import { isBrowserEditor } from "@/lib/product-mode"
import { compressImage, isHeicFile, HEIC_UNSUPPORTED_MESSAGE, type CompressOptions } from "@/lib/image-compression"
import { UploadDomainError, type UploadErrorCode } from "@underleaf/contracts/errors"

export interface UploadResult {
  url: string
  contentType: string
  key: string
}

export interface UploadOptions {
  signal?: AbortSignal
  onProgress?: (pct: number) => void
  draftId?: string
  compress?: boolean | CompressOptions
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
    super(code, message, { status, cause })
    this.name = "UploadError"
  }
}

function isAbortLike(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError"
    || !!err && typeof err === "object" && (err as { name?: unknown }).name === "AbortError"
}

function jpegName(name: string): string {
  return `${name.replace(/\.[^.]+$/, "") || "image"}.jpg`
}

/**
 * HEIC/HEIF photos (the iPhone default) as JPEG, so a document never stores an
 * image Chromium can't show. Where the page can't decode HEIC itself (Chromium,
 * so the app), the person is asked to convert it: nothing unreadable is stored.
 */
export async function convertHeicToJpeg(file: File): Promise<File> {
  if (!isHeicFile(file)) return file
  try {
    const jpeg = await compressImage(file, { format: "image/jpeg", quality: 0.9, strict: true, keepWhenLarger: true })
    if (jpeg.type === "image/jpeg") return new File([jpeg], jpegName(file.name), { type: "image/jpeg" })
  } catch {
    // This page can't decode HEIC.
  }
  throw new Error(HEIC_UNSUPPORTED_MESSAGE)
}

async function compressBeforeUpload(file: File, opts: UploadOptions): Promise<File> {
  if (isHeicFile(file)) {
    // Raw HEIC never reaches storage: browsers other than Safari and the
    // print view can't render it.
    try {
      file = await convertHeicToJpeg(file)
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
  if (!desktop || !documentPath) throw new UploadError("The image could not be added")
  try {
    const result = await desktop.upload(documentPath, key, processed.type || "application/octet-stream", await processed.arrayBuffer())
    options.onProgress?.(100)
    return result
  } catch (err) {
    throw new UploadError(typeof err === "string" ? err : err instanceof Error ? err.message : "The image could not be added", undefined, err)
  }
}
