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

function hasAlpha(img: HTMLImageElement): boolean {
  const w = Math.min(img.naturalWidth, 100)
  const h = Math.min(img.naturalHeight, 100)
  const canvas = document.createElement("canvas")
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext("2d")!
  ctx.drawImage(img, 0, 0, w, h)
  const data = ctx.getImageData(0, 0, w, h).data
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 255) return true
  }
  return false
}

function calculateDimensions(img: HTMLImageElement, opts: CompressOptions): { width: number; height: number } {
  let { naturalWidth: w, naturalHeight: h } = img
  const maxW = opts.maxWidth ?? Infinity
  const maxH = opts.maxHeight ?? Infinity
  if (w > maxW) { h = h * (maxW / w); w = maxW }
  if (h > maxH) { w = w * (maxH / h); h = maxH }
  return { width: Math.round(w), height: Math.round(h) }
}

export async function compressImage(file: File, opts: CompressOptions): Promise<File> {
  if (file.type === "image/svg+xml" || file.type === "image/gif") return file

  let img: HTMLImageElement
  try {
    img = await loadImage(file)
  } catch {
    return file
  }

  const quality = opts.quality ?? 0.85

  if (quality >= 0.9) {
    const targetW = opts.maxWidth ?? img.naturalWidth
    const targetH = opts.maxHeight ?? img.naturalHeight
    if (targetW >= img.naturalWidth * 0.9 && targetH >= img.naturalHeight * 0.9) {
      return file
    }
  }

  const format = opts.format ?? (() => {
    if (file.type === "image/jpeg" || file.type === "image/jpg") return "image/jpeg"
    if (file.type === "image/webp") return "image/webp"
    if (file.type === "image/png" && !hasAlpha(img)) return "image/jpeg"
    return "image/png"
  })()

  const { width, height } = calculateDimensions(img, opts)
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext("2d")
  if (!ctx) return file
  if (width < img.naturalWidth || height < img.naturalHeight) {
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = "high"
  }
  ctx.drawImage(img, 0, 0, width, height)
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), format, quality)
  })
  if (!blob) return file
  const ext = format === "image/jpeg" ? "jpg" : format === "image/webp" ? "webp" : "png"
  const name = file.name.replace(/\.[^.]+$/, "") + "." + ext
  return new File([blob], name, { type: format })
}

function isCanvasCroppable(file: File): boolean {
  return !(file.type === "image/svg+xml" || file.type === "image/gif" || file.type.startsWith("image/heic") || file.type.startsWith("image/heif"))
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
