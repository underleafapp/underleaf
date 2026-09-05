const MAX_PREVIEW_SIZE = 800
const PREVIEW_QUALITY = 0.82
const DIM_MEASURE_TIMEOUT_MS = 1500

export interface ImagePreviewResult {
  preview: string
  naturalWidth: number
  naturalHeight: number
}

function measureImageDims(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image()
    const timer = setTimeout(() => resolve({ width: 0, height: 0 }), DIM_MEASURE_TIMEOUT_MS)
    img.onload = () => {
      clearTimeout(timer)
      resolve({ width: img.naturalWidth, height: img.naturalHeight })
    }
    img.onerror = () => {
      clearTimeout(timer)
      resolve({ width: 0, height: 0 })
    }
    img.src = url
  })
}

function createObjectUrl(file: Blob): string {
  return typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : ""
}

async function fallbackPreview(file: File): Promise<ImagePreviewResult> {
  const preview = createObjectUrl(file)
  if (!preview) {
    return { preview: "", naturalWidth: 0, naturalHeight: 0 }
  }
  const { width, height } = await measureImageDims(preview)
  return { preview, naturalWidth: width, naturalHeight: height }
}

export async function createImagePreview(file: File): Promise<ImagePreviewResult> {
  if (typeof createImageBitmap !== "function") {
    return fallbackPreview(file)
  }

  let bitmap: ImageBitmap | null = null
  try {
    bitmap = await createImageBitmap(file)
    const { width, height } = bitmap
    const scale = Math.min(1, MAX_PREVIEW_SIZE / width, MAX_PREVIEW_SIZE / height)
    if (scale === 1) {
      return { preview: createObjectUrl(file), naturalWidth: width, naturalHeight: height }
    }

    const canvasWidth = Math.max(1, Math.round(width * scale))
    const canvasHeight = Math.max(1, Math.round(height * scale))

    const canvas = document.createElement("canvas")
    canvas.width = canvasWidth
    canvas.height = canvasHeight
    const ctx = canvas.getContext("2d")
    if (!ctx) return fallbackPreview(file)

    ctx.drawImage(bitmap, 0, 0, canvasWidth, canvasHeight)
    const mimeType = file.type === "image/png" || file.type === "image/webp" || file.type === "image/gif"
      ? "image/webp"
      : "image/jpeg"
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, mimeType, PREVIEW_QUALITY)
    })
    if (!blob) return fallbackPreview(file)

    return { preview: createObjectUrl(blob), naturalWidth: width, naturalHeight: height }
  } catch {
    return fallbackPreview(file)
  } finally {
    if (bitmap) {
      try {
        bitmap.close()
      } catch {}
    }
  }
}
