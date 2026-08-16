import type { ImageRegion } from "./figures"

/**
 * DOM-only rasterization: crops a figure region from a rendered PDF page
 * and produces a PNG `File` ready for the image-block pipeline (saved via
 * the existing `uploadImage` path).
 */

export interface RasterizedImage {
  file: File
  preview: string
}

export interface RasterizeOptions {
  /** Longest side (px) of the cropped output. */
  maxOutputSide?: number
  /** Longest side (px) of the intermediate full-page render. */
  maxPageRenderSide?: number
}

const DEFAULT_MAX_OUTPUT_SIDE = 2000
const DEFAULT_MAX_PAGE_RENDER_SIDE = 3000

interface PdfPageLike {
  getViewport(opts: { scale: number }): { width: number; height: number; scale: number }
  render(opts: {
    canvasContext: CanvasRenderingContext2D
    viewport: { width: number; height: number; scale: number }
  }): { promise: Promise<void> }
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error("Canvas toBlob returned no image"))
    }, "image/png")
  })
}

/**
 * Render the full page once, crop the region, and return the PNG file plus
 * a preview object URL. Throws on render failures — callers decide whether
 * a failed figure import is fatal (it is not).
 */
export async function rasterizeRegion(
  page: PdfPageLike,
  region: ImageRegion,
  pageNumber: number,
  options?: RasterizeOptions,
): Promise<RasterizedImage> {
  const maxOutputSide = options?.maxOutputSide ?? DEFAULT_MAX_OUTPUT_SIDE
  const maxPageRenderSide = options?.maxPageRenderSide ?? DEFAULT_MAX_PAGE_RENDER_SIDE

  const base = page.getViewport({ scale: 1 })
  const regionMaxSide = Math.max(region.width, region.height)
  if (regionMaxSide <= 0) throw new Error("Empty figure region")

  // One scale that keeps both the full-page render and the crop within
  // their caps. Scales below 0.05 produce useless crops; guard.
  const scale = Math.min(
    2,
    maxPageRenderSide / Math.max(base.width, base.height),
    maxOutputSide / regionMaxSide,
  )
  if (scale <= 0.05) throw new Error("Figure region too small to rasterize")

  const viewport = page.getViewport({ scale })

  const pageCanvas = document.createElement("canvas")
  pageCanvas.width = Math.max(1, Math.round(viewport.width))
  pageCanvas.height = Math.max(1, Math.round(viewport.height))
  const pageCtx = pageCanvas.getContext("2d")
  if (!pageCtx) throw new Error("Canvas 2D context unavailable")

  await page.render({ canvasContext: pageCtx, viewport }).promise

  const outWidth = Math.max(1, Math.round(region.width * scale))
  const outHeight = Math.max(1, Math.round(region.height * scale))
  const crop = document.createElement("canvas")
  crop.width = outWidth
  crop.height = outHeight
  const cropCtx = crop.getContext("2d")
  if (!cropCtx) throw new Error("Canvas 2D context unavailable")
  cropCtx.drawImage(
    pageCanvas,
    region.x * scale,
    region.y * scale,
    region.width * scale,
    region.height * scale,
    0,
    0,
    outWidth,
    outHeight,
  )

  const blob = await canvasToPngBlob(crop)
  const file = new File([blob], `figure-p${pageNumber}.png`, { type: "image/png" })
  return { file, preview: URL.createObjectURL(file) }
}
