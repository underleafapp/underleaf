import imageCompression from "browser-image-compression"
import { logger } from "@/lib/client-logger"
import type { CropRect } from "@/types/block"

export interface CompressOptions {
  maxWidth?: number
  maxHeight?: number
  quality?: number
  format?: "image/jpeg" | "image/webp" | "image/png"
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
    const compressed = await imageCompression(file, options)
    if (compressed.size >= file.size) return file
    return compressed
  } catch {
    return file
  }
}

export const COMPRESS_FOR_UPLOAD: CompressOptions = {
  maxWidth: 2000,
  quality: 0.7,
}

const HEIC_MIME_RE = /^image\/heic/i
const HEIF_MIME_RE = /^image\/heif/i
const HEIC_EXT_RE = /\.(heic|heif)$/i

export const MAX_HEIC_DIM = 3200

export const HEIC_UNSUPPORTED_MESSAGE =
  "This HEIC/HEIF image can't be opened in your browser. Please convert it to JPEG or PNG and try again."

export function isHeicFile(file: File): boolean {
  return HEIC_MIME_RE.test(file.type) || HEIF_MIME_RE.test(file.type) || HEIC_EXT_RE.test(file.name)
}

/**
 * Converts HEIC/HEIF files to JPEG using the browser's native decoder so
 * canvas, Typst WASM, and DOCX export can render them. The decoded image is
 * drawn directly onto a canvas capped at MAX_HEIC_DIM pixels on the longest
 * side — never at full resolution, since Safari limits canvas area to
 * ~16.7MP and iPhone photos routinely exceed that.
 *
 * Browsers without HEVC decode (e.g. Firefox) reject the file with a clear
 * error instead of uploading an undecodable blob. Non-HEIC files are
 * returned unchanged.
 */
export async function ensureDecodableImage(file: File): Promise<File> {
  if (!isHeicFile(file)) return file

  let source: CanvasImageSource
  try {
    source = await decodeHeic(file)
  } catch (err) {
    logger.warn(`[image] HEIC decode failed: ${err instanceof Error ? err.message : String(err)}`)
    throw new Error(HEIC_UNSUPPORTED_MESSAGE)
  }

  const dims = source as { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number }
  const naturalWidth = dims.naturalWidth ?? dims.width ?? 0
  const naturalHeight = dims.naturalHeight ?? dims.height ?? 0
  if (!naturalWidth || !naturalHeight) throw new Error("Decoded image has no dimensions")
  const scale = Math.min(1, MAX_HEIC_DIM / Math.max(naturalWidth, naturalHeight))
  const width = Math.max(1, Math.round(naturalWidth * scale))
  const height = Math.max(1, Math.round(naturalHeight * scale))

  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext("2d")
  if (!ctx) {
    throw new Error(HEIC_UNSUPPORTED_MESSAGE)
  }
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = "high"
  ctx.drawImage(source, 0, 0, width, height)

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, "image/jpeg", 0.88)
  })
  if (!blob) {
    throw new Error(HEIC_UNSUPPORTED_MESSAGE)
  }

  const baseName = file.name.replace(HEIC_EXT_RE, "")
  return new File([blob], baseName ? `${baseName}.jpg` : "image.jpg", { type: "image/jpeg" })
}

async function decodeHeic(file: File): Promise<CanvasImageSource> {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file)
    } catch {
      // Some browsers (older Safari) can render HEIC through <img> but not
      // through createImageBitmap — fall through to the element path.
    }
  }
  return loadImage(file)
}

export const COMPRESS_FOR_PDF: CompressOptions = {
  maxWidth: 1600,
  quality: 0.6,
}

const UNSUPPORTED_CROP_TYPES = ["image/svg+xml", "image/gif"]
const UNSUPPORTED_CROP_EXT_RE = /\.(svg|gif|heic|heif)(?:[?#]|$)/i

function isUnsupportedCropType(type: string): boolean {
  const t = type.toLowerCase()
  return UNSUPPORTED_CROP_TYPES.includes(t) || t.startsWith("image/heic") || t.startsWith("image/heif")
}

export function isCropSupported(type: string | undefined, url: string | undefined): boolean {
  if (type != null && type !== "") {
    return !isUnsupportedCropType(type)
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

  const sx = Math.round(crop.x * img.naturalWidth)
  const sy = Math.round(crop.y * img.naturalHeight)
  const sw = Math.round(crop.width * img.naturalWidth)
  const sh = Math.round(crop.height * img.naturalHeight)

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
