import imageCompression from "browser-image-compression"
import { logger } from "@/lib/client-logger"
import { captureSentryException } from "@/lib/sentry"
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

export function isHeicFile(file: File): boolean {
  return HEIC_MIME_RE.test(file.type) || HEIF_MIME_RE.test(file.type) || HEIC_EXT_RE.test(file.name)
}

/**
 * Converts HEIC/HEIF files to PNG so browsers, canvas, Typst WASM, and DOCX
 * export can decode them (only Safari can render HEIC natively). Non-HEIC
 * files are returned unchanged. If conversion fails, the original file is
 * returned so the caller can surface the error to the user.
 *
 * heic2any is imported lazily — it spawns a Worker (with bundled libheif
 * WASM) at module load, so it should never be loaded eagerly.
 */
export async function ensureDecodableImage(file: File): Promise<File> {
  if (!isHeicFile(file)) return file

  try {
    const { default: heic2any } = await import("heic2any")
    const converted = await heic2any({ blob: file, toType: "image/png" })
    const blob = Array.isArray(converted) ? converted[0] : converted
    if (!blob) return file
    const baseName = file.name.replace(HEIC_EXT_RE, "")
    return new File([blob], baseName ? `${baseName}.png` : "image.png", { type: "image/png" })
  } catch (err) {
    logger.warn(`[image] HEIC conversion failed: ${err instanceof Error ? err.message : String(err)}`)
    captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "heicConversion" })
    return file
  }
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
