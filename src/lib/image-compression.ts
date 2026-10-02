import type imageCompression from "browser-image-compression"
export interface CropRect {
  x: number
  y: number
  width: number
  height: number
}

export interface CompressOptions {
  maxWidth?: number
  maxHeight?: number
  quality?: number
  format?: "image/jpeg" | "image/webp" | "image/png"
  /** Return the compressed output even when it is larger than the input. */
  keepWhenLarger?: boolean
  /** Throw on decode/compression failure instead of returning the original file. */
  strict?: boolean
}

export function getTargetWidth(
  displayWidthPct: number,
  naturalWidth: number,
  contentAreaWidthMM: number,
  dpi = 200,
): number {
  const targetPx = Math.round(contentAreaWidthMM * (displayWidthPct / 100) * (dpi / 25.4))
  return Math.max(100, Math.min(naturalWidth, targetPx))
}

export function qualityFromLevel(level: number, fileSize: number): number {
  const baseQuality = 0.1 + (level / 100) * 0.85
  const mb = fileSize / (1024 * 1024)
  const sizeFactor = Math.max(0.4, 1 - Math.log2(Math.max(1, mb)) * 0.12)
  return Math.round(Math.max(0.1, Math.min(0.95, baseQuality * sizeFactor)) * 100) / 100
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => { URL.revokeObjectURL(url); resolve(img) }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Failed to load image")) }
    img.src = url
  })
}

export async function compressImage(file: File, opts: CompressOptions): Promise<File> {
  if (file.type === "image/svg+xml" || file.type === "image/gif") return file

  const options: Parameters<typeof imageCompression>[1] = {}
  if (opts.maxWidth) options.maxWidthOrHeight = opts.maxWidth
  if (opts.quality != null) options.initialQuality = opts.quality
  if (opts.format) options.fileType = opts.format

  try {
    const { default: compress } = await import('browser-image-compression')
    const compressed = await compress(file, options)
    if (!opts.keepWhenLarger && compressed.size >= file.size) return file
    return compressed
  } catch (err) {
    if (opts.strict) throw err
    return file
  }
}

const HEIC_MIME_RE = /^image\/heic/i
const HEIF_MIME_RE = /^image\/heif/i
const HEIC_EXT_RE = /\.(heic|heif)$/i

export const HEIC_UNSUPPORTED_MESSAGE =
  "This HEIC/HEIF image can't be opened in your browser. Please convert it to JPEG or PNG and try again."

export function isHeicFile(file: File): boolean {
  return HEIC_MIME_RE.test(file.type) || HEIF_MIME_RE.test(file.type) || HEIC_EXT_RE.test(file.name)
}

async function decodeImageSource(file: File): Promise<CanvasImageSource> {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file)
    } catch {
      // Some browsers can render HEIC through <img> but not through
      // createImageBitmap — fall through to the element path.
    }
  }
  return loadImage(file)
}

/**
 * Verifies the browser can natively decode a HEIC/HEIF file without
 * converting it. Throws HEIC_UNSUPPORTED_MESSAGE when it cannot. Non-HEIC
 * files pass through untouched.
 */
export async function assertImageDecodable(file: File): Promise<void> {
  if (!isHeicFile(file)) return
  let source: CanvasImageSource | null = null
  try {
    source = await decodeImageSource(file)
  } catch {
    throw new Error(HEIC_UNSUPPORTED_MESSAGE)
  } finally {
    if (source && typeof (source as ImageBitmap).close === "function") {
      try {
        (source as ImageBitmap).close()
      } catch {}
    }
  }
}

export const COMPRESS_FOR_UPLOAD: CompressOptions = {
  maxWidth: 2000,
  quality: 0.7,
}

export const COMPRESS_FOR_PDF: CompressOptions = {
  maxWidth: 1600,
  quality: 0.6,
}

const UNSUPPORTED_CROP_TYPES = ["image/svg+xml", "image/gif"]
const UNSUPPORTED_CROP_EXT_RE = /\.(svg|gif)(?:[?#]|$)/i

function isUnsupportedCropType(type: string): boolean {
  const t = type.toLowerCase()
  return UNSUPPORTED_CROP_TYPES.includes(t)
}

export function isCropSupported(type: string | File | undefined, url: string | undefined): boolean {
  const mimeType = typeof type === "string" ? type : type && typeof type === "object" && "type" in type ? (type as File).type : undefined
  if (mimeType != null && mimeType !== "") {
    return !isUnsupportedCropType(mimeType)
  }
  if (!url) return false
  const path = url.split(/[?#]/)[0]
  if (path.startsWith("data:")) {
    const mime = path.slice(5).split(/[;,]/)[0]
    return mime ? !isUnsupportedCropType(mime) : true
  }
  return !UNSUPPORTED_CROP_EXT_RE.test(path)
}

function isCanvasCroppable(file: File): boolean {
  return isCropSupported(file.type, undefined)
}

export async function applyImageCrop(file: File, crop: CropRect): Promise<File> {
  if (!isCanvasCroppable(file)) return file

  let img: HTMLImageElement
  try {
    img = await loadImage(file)
  } catch {
    return file
  }

  const rawX = Math.max(0, Math.min(1, Number(crop.x) || 0))
  const rawY = Math.max(0, Math.min(1, Number(crop.y) || 0))
  const rawW = Math.max(0, Math.min(1 - rawX, Number(crop.width) || 0))
  const rawH = Math.max(0, Math.min(1 - rawY, Number(crop.height) || 0))

  const sx = Math.round(rawX * img.naturalWidth)
  const sy = Math.round(rawY * img.naturalHeight)
  const sw = Math.round(rawW * img.naturalWidth)
  const sh = Math.round(rawH * img.naturalHeight)

  if (sw <= 0 || sh <= 0) return file

  const canvas = document.createElement("canvas")
  canvas.width = sw
  canvas.height = sh
  const ctx = canvas.getContext("2d")
  if (!ctx) return file

  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = "high"
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh)

  const format = file.type === "image/jpeg" || file.type === "image/jpg" ? "image/jpeg"
    : file.type === "image/webp" ? "image/webp"
    : "image/png"

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), format, 0.92)
  })
  if (!blob) return file

  const ext = format === "image/jpeg" ? "jpg" : format === "image/webp" ? "webp" : "png"
  const name = file.name.replace(/\.[^.]+$/, "") + "." + ext
  return new File([blob], name, { type: format })
}
