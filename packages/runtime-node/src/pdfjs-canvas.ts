import { createRequire } from "node:module"
import { RuntimeError } from "./errors"

export interface PdfJsCanvasContext {
  fillStyle: string
  fillRect(x: number, y: number, width: number, height: number): void
  getImageData(x: number, y: number, width: number, height: number): { data: Uint8ClampedArray }
  drawImage(
    image: PdfJsCanvas,
    sourceX: number,
    sourceY: number,
    sourceWidth: number,
    sourceHeight: number,
    destinationX: number,
    destinationY: number,
    destinationWidth: number,
    destinationHeight: number,
  ): void
}

export interface PdfJsCanvas {
  width: number
  height: number
  getContext(contextId: "2d"): PdfJsCanvasContext
  toBuffer(mimeType: "image/png"): Uint8Array
  encode(format: "png"): Promise<Uint8Array>
}

interface PdfJsCanvasModule {
  createCanvas(width: number, height: number): PdfJsCanvas
}

function loadPdfJsCanvas(): PdfJsCanvasModule {
  try {
    const require = createRequire(import.meta.url)
    const pdfJsEntry = require.resolve("pdfjs-dist/legacy/build/pdf.mjs")
    const requireFromPdfJs = createRequire(pdfJsEntry)
    const canvasModule: unknown = requireFromPdfJs("@napi-rs/canvas")
    if (
      typeof canvasModule !== "object"
      || canvasModule === null
      || !("createCanvas" in canvasModule)
      || typeof canvasModule.createCanvas !== "function"
    ) {
      throw new Error("The PDF.js canvas peer does not export createCanvas().")
    }
    return canvasModule as PdfJsCanvasModule
  } catch (cause) {
    throw new RuntimeError("CAPABILITY_UNAVAILABLE", "The PDF.js-compatible canvas runtime could not be loaded.", { cause })
  }
}

/**
 * The PDF.js rendering classes and its Node canvas peer must share one N-API
 * canvas build. The app's image codecs use their own separately pinned build.
 */
export const pdfJsCanvas = loadPdfJsCanvas()
