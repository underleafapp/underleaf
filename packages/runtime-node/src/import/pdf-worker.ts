import { createRequire } from "node:module"
import { parentPort, workerData } from "node:worker_threads"
import Tesseract from "tesseract.js"
import { OPS } from "pdfjs-dist/legacy/build/pdf.mjs"
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs"
import type { ImportItem } from "@underleaf/document-export/import-model"
import { buildLines, type RawLine } from "@underleaf/document-export/pdf-import/line-model"
import { reorderByColumns } from "@underleaf/document-export/pdf-import/columns"
import { stripNoise, type PageLines } from "@underleaf/document-export/pdf-import/noise"
import { classifyPage } from "@underleaf/document-export/pdf-import/classify"
import { findImageRegions, type ImageRegion, type PdfOps } from "@underleaf/document-export/pdf-import/figures"
import { textContentToFragments } from "@underleaf/document-export/pdf-import/text-layer"
import { groupRows, findTableRowGroups } from "@underleaf/document-export/pdf-import/table-rows"
import type { ImportWorkerDiagnostic, ImportWorkerItem, ImportWorkerResult } from "./worker-protocol"
import { MAX_IMPORT_ASSET_BYTES, MAX_IMPORT_ASSET_COUNT, MAX_IMPORT_TOTAL_ASSET_BYTES } from "./asset-limits"
import { pdfJsCanvas, type PdfJsCanvas } from "../pdfjs-canvas"
import { standaloneFile } from "../standalone"

interface PdfWorkerPayload {
  bytes: Uint8Array
  fileName: string
  localOcr: boolean
}

interface PdfPage {
  getViewport(options: { scale: number }): {
    width: number
    height: number
    scale: number
    transform: number[]
  }
  getTextContent(): Promise<{
    items: unknown[]
    styles?: Record<string, { fontFamily?: string; vertical?: boolean }>
  }>
  getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[] }>
  render(options: {
    canvas: HTMLCanvasElement
    canvasContext: CanvasRenderingContext2D
    viewport: { width: number; height: number; scale: number }
    background: string
  }): { promise: Promise<void> }
  cleanup(): void
}

interface PageExtraction {
  page: PdfPage
  lines: RawLine[]
  height: number
  figures: ImageRegion[]
}

const parent = parentPort
if (!parent) throw new Error("PDF worker requires a parent port.")
const workerPort = parent

const PDF_OPS: PdfOps = {
  transform: OPS.transform,
  save: OPS.save,
  restore: OPS.restore,
  paintNamedImage: OPS.paintImageXObject,
  paintInlineImage: OPS.paintInlineImageXObject,
}
const MAX_PAGES = 500
const MAX_PAGE_RENDER_SIDE = 3_000
const RENDER_SCALE = 1.5
const BLANK_INK_RATIO = 0.005
const require = createRequire(import.meta.url)

/** English OCR data: embedded in the standalone executable, else the installed package. */
function englishData(): { langPath: string; gzip: boolean } {
  const embedded = standaloneFile("ocrLanguageDirectory")
  if (embedded) return { langPath: embedded, gzip: true }
  return require("@tesseract.js-data/eng") as { langPath: string; gzip: boolean }
}

function isPdfTextItem(value: unknown): value is {
  str: string
  transform: number[]
  width: number
  height: number
  fontName: string
  dir?: "ltr" | "rtl" | "ttb"
  hasEOL?: boolean
} {
  return typeof value === "object" && value !== null && "str" in value && typeof value.str === "string"
}

function tableProtectedLines(lines: RawLine[]): Set<RawLine> {
  return new Set(findTableRowGroups(groupRows(lines)).flatMap((group) => group.lines))
}

async function extractPage(page: PdfPage): Promise<PageExtraction> {
  const viewport = page.getViewport({ scale: 1 })
  const textContent = await page.getTextContent()
  const fragments = textContentToFragments(
    textContent.items.filter(isPdfTextItem),
    viewport.transform,
    textContent.styles,
  )
  const lines = buildLines(fragments)
  const protectedLines = tableProtectedLines(lines)
  const reordered = reorderByColumns(lines.filter((line) => !protectedLines.has(line)), viewport.width)
  const merged = [...reordered, ...protectedLines].sort((left, right) => left.y - right.y || left.minX - right.minX)

  let figures: ImageRegion[] = []
  try {
    const operatorList = await page.getOperatorList()
    const operations = operatorList.fnArray.map((fn, index) => ({
      fn,
      args: (operatorList.argsArray[index] as unknown[]) ?? [],
    }))
    figures = findImageRegions(operations, viewport.transform, PDF_OPS, {
      pageWidth: viewport.width,
      pageHeight: viewport.height,
    })
  } catch {
    // A damaged optional image operator list does not invalidate the text layer.
  }
  return { page, lines: merged, height: viewport.height, figures }
}

function hasUsableText(lines: readonly RawLine[]): boolean {
  const text = lines.map((line) => line.text).join(" ")
  let letters = 0
  let nonSpace = 0
  let suspicious = 0
  for (const character of text) {
    if (/\s/u.test(character)) continue
    nonSpace += 1
    if (/\p{L}/u.test(character)) letters += 1
    if (character === "\uFFFD" || /[\uE000-\uF8FF]/u.test(character)) suspicious += 1
  }
  return nonSpace > 0 && letters / nonSpace >= 0.12 && suspicious / nonSpace <= 0.2
}

function makePageCanvas(page: PdfPage): { canvas: PdfJsCanvas; scale: number } {
  const base = page.getViewport({ scale: 1 })
  const scale = Math.min(RENDER_SCALE, MAX_PAGE_RENDER_SIDE / Math.max(base.width, base.height))
  const viewport = page.getViewport({ scale })
  const width = Math.max(1, Math.ceil(viewport.width))
  const height = Math.max(1, Math.ceil(viewport.height))
  if (width * height > 20_000_000) throw new Error("Rendered page exceeds the 20 megapixel safety limit.")
  const canvas = pdfJsCanvas.createCanvas(width, height)
  const context = canvas.getContext("2d")
  context.fillStyle = "#ffffff"
  context.fillRect(0, 0, width, height)
  return { canvas, scale }
}

async function renderPage(page: PdfPage): Promise<{ canvas: PdfJsCanvas; scale: number }> {
  const result = makePageCanvas(page)
  await page.render({
    canvas: result.canvas as unknown as HTMLCanvasElement,
    canvasContext: result.canvas.getContext("2d") as unknown as CanvasRenderingContext2D,
    viewport: page.getViewport({ scale: result.scale }),
    background: "#ffffff",
  }).promise
  return result
}

function isBlankPage(canvas: PdfJsCanvas): boolean {
  const context = canvas.getContext("2d")
  const image = context.getImageData(0, 0, canvas.width, canvas.height).data
  const step = 8
  let ink = 0
  let sampled = 0
  for (let y = 0; y < canvas.height; y += step) {
    for (let x = 0; x < canvas.width; x += step) {
      const index = (y * canvas.width + x) * 4
      sampled += 1
      if (image[index] < 245 || image[index + 1] < 245 || image[index + 2] < 245) ink += 1
    }
  }
  return sampled === 0 || ink / sampled < BLANK_INK_RATIO
}

function cropFigure(
  pageCanvas: PdfJsCanvas,
  region: ImageRegion,
  page: PdfPage,
): { bytes: Uint8Array; width: number; height: number } | null {
  const base = page.getViewport({ scale: 1 })
  const scaleX = pageCanvas.width / base.width
  const scaleY = pageCanvas.height / base.height
  const x = Math.max(0, Math.floor(region.x * scaleX))
  const y = Math.max(0, Math.floor(region.y * scaleY))
  const right = Math.min(pageCanvas.width, Math.ceil((region.x + region.width) * scaleX))
  const bottom = Math.min(pageCanvas.height, Math.ceil((region.y + region.height) * scaleY))
  const width = right - x
  const height = bottom - y
  if (width < 1 || height < 1 || width * height > 20_000_000) return null
  const canvas = pdfJsCanvas.createCanvas(width, height)
  canvas.getContext("2d").drawImage(pageCanvas, x, y, width, height, 0, 0, width, height)
  const bytes = Uint8Array.from(canvas.toBuffer("image/png"))
  canvas.width = 0
  canvas.height = 0
  return { bytes, width, height }
}

async function createOcrWorker(): Promise<Tesseract.Worker> {
  const data = englishData()
  const workerPath = standaloneFile("ocrWorker")
  return Tesseract.createWorker("eng", Tesseract.OEM.LSTM_ONLY, {
    langPath: data.langPath,
    gzip: data.gzip,
    ...(workerPath ? { workerPath } : {}),
    cacheMethod: "none",
    logger: () => undefined,
  })
}

async function main(payload: PdfWorkerPayload): Promise<void> {
  const diagnostics: ImportWorkerDiagnostic[] = []
  const items: ImportWorkerItem[] = []
  const pageFailures = new Map<number, string>()
  const pageResults = new Map<number, PageExtraction>()
  let recoveredImageCount = 0
  let recoveredImageBytes = 0
  const source = Uint8Array.from(payload.bytes)
  const loadingTask = getDocument({ data: source, useSystemFonts: false, isEvalSupported: false })
  let pdf: Awaited<typeof loadingTask.promise> | undefined
  let ocrWorker: Tesseract.Worker | undefined

  try {
    pdf = await loadingTask.promise
    if (!Number.isInteger(pdf.numPages) || pdf.numPages < 1) {
      throw new Error("The PDF contains no readable pages.")
    }
    if (pdf.numPages > MAX_PAGES) throw new Error(`The PDF exceeds the ${MAX_PAGES}-page import limit.`)

    const pages: PageLines[] = []
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      try {
        const page = await pdf.getPage(pageNumber) as unknown as PdfPage
        const extracted = await extractPage(page)
        pageResults.set(pageNumber, extracted)
        pages.push({ pageNumber, pageHeight: extracted.height, lines: extracted.lines })
      } catch (error) {
        pageFailures.set(pageNumber, error instanceof Error ? error.message : String(error))
        pages.push({ pageNumber, pageHeight: 0, lines: [] })
      }
      workerPort.postMessage({ type: "progress", completed: pageNumber, total: pdf.numPages, message: `Read PDF page ${pageNumber}` })
    }

    const cleanedPages = stripNoise(pages)
    for (const pageLines of cleanedPages) {
      const pageNumber = pageLines.pageNumber
      const extraction = pageResults.get(pageNumber)
      if (extraction) {
        const classified = classifyPage(pageLines.lines, pageNumber)
        classified.forEach((item, index) => {
          items.push({ item: { ...item, id: `pdf-p${pageNumber}-i${index}`, source: "pdf" } as ImportWorkerItem["item"] })
        })
      } else {
        diagnostics.push({
          code: "pdf-page-extraction-failed",
          severity: "warning",
          message: `Page ${pageNumber} text could not be extracted: ${pageFailures.get(pageNumber) ?? "unknown PDF error"}`,
          path: [pageNumber],
        })
      }

      const scanned = !hasUsableText(pageLines.lines)
      const hasFigures = (extraction?.figures.length ?? 0) > 0
      if (!scanned && !hasFigures) continue
      if (!extraction) continue

      let rendered: Awaited<ReturnType<typeof renderPage>> | undefined
      try {
        rendered = await renderPage(extraction.page)
      } catch (error) {
        diagnostics.push({
          code: "pdf-page-render-failed",
          severity: "warning",
          message: `Page ${pageNumber} could not be rendered for image recovery: ${error instanceof Error ? error.message : String(error)}`,
          path: [pageNumber],
        })
      }

      if (rendered) {
        for (let index = 0; index < extraction.figures.length; index += 1) {
          const region = extraction.figures[index]
          try {
            const crop = cropFigure(rendered.canvas, region, extraction.page)
            if (!crop) continue
            if (crop.bytes.byteLength > MAX_IMPORT_ASSET_BYTES) {
              diagnostics.push({ code: "pdf-figure-too-large", severity: "warning", message: `A figure on page ${pageNumber} exceeded the 25 MiB limit and was skipped.`, path: [pageNumber] })
              continue
            }
            if (recoveredImageCount >= MAX_IMPORT_ASSET_COUNT || recoveredImageBytes + crop.bytes.byteLength > MAX_IMPORT_TOTAL_ASSET_BYTES) {
              diagnostics.push({ code: "pdf-figure-limit", severity: "warning", message: "Remaining embedded figures exceeded the import asset limits and were skipped.", path: [pageNumber] })
              continue
            }
            recoveredImageCount += 1
            recoveredImageBytes += crop.bytes.byteLength
            const image: ImportWorkerItem["image"] = {
              fileName: `figure-p${pageNumber}-${index + 1}.png`,
              mimeType: "image/png",
              bytes: crop.bytes,
              width: crop.width,
              height: crop.height,
            }
            const item: Extract<ImportItem, { kind: "image" }> = {
              kind: "image",
              id: `pdf-p${pageNumber}-figure-${index + 1}`,
              source: "pdf",
              page: pageNumber,
              confidence: "medium",
              engine: "text",
              x: region.x,
              y: region.y,
              width: region.width,
              height: region.height,
            }
            items.push({ item, image })
          } catch {
            diagnostics.push({
              code: "pdf-figure-recovery-failed",
              severity: "warning",
              message: `An embedded figure on page ${pageNumber} could not be recovered.`,
              path: [pageNumber],
            })
          }
        }

        if (scanned) {
          if (!payload.localOcr) {
            diagnostics.push({
              code: "pdf-local-ocr-disabled",
              severity: "info",
              message: `Page ${pageNumber} has no usable text layer. Enable local OCR or review the source page manually.`,
              path: [pageNumber],
            })
          } else {
            try {
              if (isBlankPage(rendered.canvas)) {
                diagnostics.push({ code: "pdf-blank-page", severity: "info", message: `Page ${pageNumber} is blank.`, path: [pageNumber] })
              } else {
                ocrWorker ??= await createOcrWorker()
                const png = Uint8Array.from(rendered.canvas.toBuffer("image/png"))
                const recognition = await ocrWorker.recognize(png as unknown as HTMLImageElement)
                const text = recognition.data.text.trim()
                if (text) {
                  const item: Extract<ImportItem, { kind: "paragraph" }> = {
                    kind: "paragraph",
                    id: `pdf-p${pageNumber}-ocr`,
                    source: "pdf",
                    page: pageNumber,
                    confidence: "low",
                    engine: "local-ocr",
                    text,
                  }
                  items.push({ item })
                  diagnostics.push({
                    code: "pdf-local-ocr-review",
                    severity: "warning",
                    message: `Page ${pageNumber} was recovered with local OCR; verify its text carefully.`,
                    path: [pageNumber],
                  })
                } else {
                  diagnostics.push({
                    code: "pdf-local-ocr-empty",
                    severity: "warning",
                    message: `Local OCR did not recover readable text from page ${pageNumber}.`,
                    path: [pageNumber],
                  })
                }
              }
            } catch (error) {
              diagnostics.push({
                code: "pdf-local-ocr-failed",
                severity: "warning",
                message: `Local OCR failed on page ${pageNumber}: ${error instanceof Error ? error.message : String(error)}`,
                path: [pageNumber],
              })
            }
          }
        }
        rendered.canvas.width = 0
        rendered.canvas.height = 0
      } else if (scanned && payload.localOcr) {
        diagnostics.push({
          code: "pdf-local-ocr-unavailable",
          severity: "warning",
          message: `Page ${pageNumber} could not be rendered for local OCR.`,
          path: [pageNumber],
        })
      }
    }

    items.sort((left, right) => {
      const a = left.item
      const b = right.item
      const yA = "y" in a && typeof a.y === "number" ? a.y : Number.MAX_SAFE_INTEGER
      const yB = "y" in b && typeof b.y === "number" ? b.y : Number.MAX_SAFE_INTEGER
      return a.page - b.page || yA - yB
    })

    if (items.length === 0 && diagnostics.every((diagnostic) => diagnostic.severity !== "error")) {
      diagnostics.push({
        code: "pdf-no-content-recovered",
        severity: "warning",
        message: "No editable content was recovered from this PDF. The source pages need manual review.",
      })
    }

    const title = payload.fileName.replace(/\.pdf$/i, "").trim() || "Imported document"
    const value: ImportWorkerResult = { title, items, diagnostics, pageCount: pdf.numPages }
    workerPort.postMessage({ type: "success", value })
  } finally {
    await ocrWorker?.terminate().catch(() => undefined)
    for (const page of pageResults.values()) page.page.cleanup()
    await (pdf ? pdf.destroy() : loadingTask.destroy()).catch(() => undefined)
  }
}

void main(workerData as PdfWorkerPayload)
  .catch((error: unknown) => {
    workerPort.postMessage({
      type: "failure",
      code: "INVALID_INPUT",
      message: `Could not read the PDF document: ${error instanceof Error ? error.message : String(error)}`,
    })
  })
  .finally(() => workerPort.close())
