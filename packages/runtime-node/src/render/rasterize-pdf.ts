import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs"
import type { OperationContext } from "@underleaf/application-core/render"
import { RuntimeError } from "../errors"
import { pdfJsCanvas } from "../pdfjs-canvas"

const DEFAULT_PPI = 144
const MIN_PPI = 36
const MAX_PPI = 600
const MAX_PAGE_PIXELS = 40_000_000
const MAX_TOTAL_PIXELS = 200_000_000
const MAX_RENDERED_BYTES = 256 * 1024 * 1024
type PdfDocument = Awaited<ReturnType<typeof getDocument>["promise"]>
type PdfPage = Awaited<ReturnType<PdfDocument["getPage"]>>

function cancellationError(signal: AbortSignal): RuntimeError {
  return new RuntimeError("CANCELLED", "PNG rendering was cancelled.", { cause: signal.reason })
}

function throwIfCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw cancellationError(signal)
}

export interface PngPage {
  pageNumber: number
  bytes: Uint8Array
  width: number
  height: number
}

/** Bounds how many rendered canvases wait for the encoder at once. */
const MAX_PENDING_ENCODES = 4

async function encodePage(canvas: ReturnType<typeof pdfJsCanvas.createCanvas>, page: Omit<PngPage, "bytes">): Promise<PngPage> {
  try {
    return { ...page, bytes: Uint8Array.from(await canvas.encode("png")) }
  } catch (error) {
    throw new RuntimeError("RENDER_FAILED", `Could not encode PDF page ${page.pageNumber}.`, { cause: error })
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

export interface RasterizedPdf {
  pages: readonly PngPage[]
  pageCount: number
}

function assertPpi(ppi: number | undefined): number {
  const value = ppi ?? DEFAULT_PPI
  if (!Number.isInteger(value) || value < MIN_PPI || value > MAX_PPI) {
    throw new RuntimeError("INVALID_INPUT", `PNG resolution must be an integer from ${MIN_PPI} to ${MAX_PPI} PPI.`)
  }
  return value
}

function selectedPages(requested: readonly number[] | undefined, pageCount: number): number[] {
  if (!requested) return Array.from({ length: pageCount }, (_, index) => index + 1)
  const seen = new Set<number>()
  for (const page of requested) {
    if (!Number.isInteger(page) || page < 1 || page > pageCount) {
      throw new RuntimeError("INVALID_INPUT", `Requested PNG page ${String(page)} is outside the available range 1–${pageCount}.`)
    }
    if (seen.has(page)) throw new RuntimeError("INVALID_INPUT", `PNG page ${page} was requested more than once.`)
    seen.add(page)
  }
  if (seen.size === 0) throw new RuntimeError("INVALID_INPUT", "PNG rendering requires at least one selected page.")
  return [...seen].sort((left, right) => left - right)
}

/** Rasterize selected PDF pages with the same page geometry PDF.js exposes to the viewer. */
export async function rasterizePdfPages(
  pdfBytes: Uint8Array,
  requestedPages: readonly number[] | undefined,
  ppi: number | undefined,
  context?: OperationContext,
): Promise<RasterizedPdf> {
  throwIfCancelled(context?.signal)
  const resolution = assertPpi(ppi)
  const loadingTask = getDocument({ data: Uint8Array.from(pdfBytes), useSystemFonts: false })
  let pdf: PdfDocument | undefined
  let documentDestroy: Promise<void> | undefined
  const destroyDocument = (): Promise<void> => documentDestroy ??= pdf ? pdf.destroy() : loadingTask.destroy()
  const signal = context?.signal
  const cancelDocument = () => { void destroyDocument().catch(() => undefined) }
  signal?.addEventListener("abort", cancelDocument, { once: true })
  if (signal?.aborted) cancelDocument()
  const encoding: Promise<PngPage>[] = []
  try {
    try {
      pdf = await loadingTask.promise
    } catch (error) {
      if (signal?.aborted) throw cancellationError(signal)
      throw error
    }
    throwIfCancelled(signal)
    const pagesToRender = selectedPages(requestedPages, pdf.numPages)
    const result: PngPage[] = []
    let totalPixels = 0
    let totalBytes = 0
    const collect = async (pending: Promise<PngPage>): Promise<void> => {
      const page = await pending
      totalBytes += page.bytes.byteLength
      if (totalBytes > MAX_RENDERED_BYTES) {
        throw new RuntimeError("INVALID_INPUT", "The requested PNG output exceeds 256 MiB. Select fewer pages or a lower PPI.")
      }
      result.push(page)
      throwIfCancelled(signal)
      context?.onProgress?.({ completed: result.length, total: pagesToRender.length, message: `Rendered page ${page.pageNumber}` })
    }

    for (let index = 0; index < pagesToRender.length; index += 1) {
      throwIfCancelled(signal)
      const pageNumber = pagesToRender[index]
      let page: PdfPage
      try {
        page = await pdf.getPage(pageNumber)
      } catch (error) {
        if (signal?.aborted) throw cancellationError(signal)
        throw new RuntimeError("RENDER_FAILED", `Could not open PDF page ${pageNumber}.`, { cause: error })
      }
      let canvas: ReturnType<typeof pdfJsCanvas.createCanvas> | undefined
      try {
        throwIfCancelled(signal)
        const viewport = page.getViewport({ scale: resolution / 72 })
        const width = Math.max(1, Math.ceil(viewport.width))
        const height = Math.max(1, Math.ceil(viewport.height))
        const pagePixels = width * height
        totalPixels += pagePixels
        if (pagePixels > MAX_PAGE_PIXELS || totalPixels > MAX_TOTAL_PIXELS) {
          throw new RuntimeError("INVALID_INPUT", "The requested PNG pages exceed the safe pixel limit. Select fewer pages or a lower PPI.")
        }

        throwIfCancelled(signal)
        canvas = pdfJsCanvas.createCanvas(width, height)
        const canvasContext = canvas.getContext("2d")
        canvasContext.fillStyle = "#ffffff"
        canvasContext.fillRect(0, 0, width, height)
        throwIfCancelled(signal)
        const renderTask = page.render({
          canvasContext: canvasContext as unknown as CanvasRenderingContext2D,
          canvas: canvas as unknown as HTMLCanvasElement,
          viewport,
          background: "#ffffff",
        })
        const cancelRender = () => {
          try { renderTask.cancel() } catch { /* The render may already have settled. */ }
        }
        signal?.addEventListener("abort", cancelRender, { once: true })
        if (signal?.aborted) cancelRender()
        try {
          await renderTask.promise
          throwIfCancelled(signal)
        } catch (error) {
          if (signal?.aborted) throw cancellationError(signal)
          throw new RuntimeError("RENDER_FAILED", `Could not rasterize PDF page ${pageNumber}.`, { cause: error })
        } finally {
          signal?.removeEventListener("abort", cancelRender)
        }

        // Encode off the main thread while PDF.js draws the next pages; the encoder owns the canvas now.
        encoding.push(encodePage(canvas, { pageNumber, width, height }))
        canvas = undefined
        if (encoding.length >= MAX_PENDING_ENCODES) await collect(encoding.shift()!)
      } finally {
        if (canvas) {
          canvas.width = 0
          canvas.height = 0
        }
        page.cleanup()
      }
    }

    while (encoding.length > 0) await collect(encoding.shift()!)
    return { pages: result, pageCount: pdf.numPages }
  } finally {
    // Pages still encoding after a failure release their canvases on their own.
    for (const pending of encoding) pending.catch(() => undefined)
    signal?.removeEventListener("abort", cancelDocument)
    await destroyDocument().catch(() => undefined)
  }
}
