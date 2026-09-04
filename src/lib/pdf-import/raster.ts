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
  session?: PageRasterSession
}

const DEFAULT_MAX_OUTPUT_SIDE = 2000
const DEFAULT_MAX_PAGE_RENDER_SIDE = 3000

export interface PdfPageLike {
  getViewport(opts: { scale: number }): { width: number; height: number; scale: number }
  render(opts: {
    canvasContext: CanvasRenderingContext2D
    viewport: { width: number; height: number; scale: number }
  }): { promise: Promise<void> }
}

export interface PageRasterSession {
  getRenderCanvas(): Promise<HTMLCanvasElement>
  dispose(): void
}

export function createPageRasterSession(page: PdfPageLike, options?: { maxPageRenderSide?: number }): PageRasterSession {
  let canvas: HTMLCanvasElement | null = null
  let renderPromise: Promise<HTMLCanvasElement> | null = null

  return {
    async getRenderCanvas() {
      if (canvas && canvas.width > 0) return canvas
      if (renderPromise) return renderPromise
      renderPromise = (async () => {
        const maxPageRenderSide = options?.maxPageRenderSide ?? DEFAULT_MAX_PAGE_RENDER_SIDE
        const base = page.getViewport({ scale: 1 })
        const scale = Math.min(2, maxPageRenderSide / Math.max(base.width, base.height))
        const viewport = page.getViewport({ scale })
        canvas = document.createElement("canvas")
        canvas.width = Math.max(1, Math.round(viewport.width))
        canvas.height = Math.max(1, Math.round(viewport.height))
        const pageCtx = canvas.getContext("2d")
        if (!pageCtx) throw new Error("Canvas 2D context unavailable")
        await page.render({ canvasContext: pageCtx, viewport }).promise
        return canvas
      })()
      return renderPromise
    },
    dispose() {
      if (canvas) {
        canvas.width = 0
        canvas.height = 0
        canvas = null
      }
      renderPromise = null
    },
  }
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

  const scale = Math.min(
    2,
    maxPageRenderSide / Math.max(base.width, base.height),
    maxOutputSide / regionMaxSide,
  )
  if (scale <= 0.05) throw new Error("Figure region too small to rasterize")

  const isSharedSession = !!options?.session
  const session = options?.session ?? createPageRasterSession(page, { maxPageRenderSide })
  const pageCanvas = await session.getRenderCanvas()

  try {
    const outWidth = Math.max(1, Math.round(Math.min(region.width * scale, maxOutputSide)))
    const outHeight = Math.max(1, Math.round(Math.min(region.height * scale, maxOutputSide)))
    const crop = document.createElement("canvas")
    crop.width = outWidth
    crop.height = outHeight
    const cropCtx = crop.getContext("2d")
    if (!cropCtx) throw new Error("Canvas 2D context unavailable")
    const canvasScaleX = base.width > 0 ? pageCanvas.width / base.width : 1
    const canvasScaleY = base.height > 0 ? pageCanvas.height / base.height : 1
    cropCtx.drawImage(
      pageCanvas,
      region.x * canvasScaleX,
      region.y * canvasScaleY,
      region.width * canvasScaleX,
      region.height * canvasScaleY,
      0,
      0,
      outWidth,
      outHeight,
    )

    const blob = await canvasToPngBlob(crop)
    const file = new File([blob], `figure-p${pageNumber}.png`, { type: "image/png" })
    return { file, preview: URL.createObjectURL(file) }
  } finally {
    if (!isSharedSession) {
      session.dispose()
    }
  }
}
