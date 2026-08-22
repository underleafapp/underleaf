import { OPS } from "pdfjs-dist"
import { withPdfDocument } from "@/lib/pdfjs-setup"
import type { ImportItem, PdfImportResult, PdfPageInfo } from "@/lib/import-model"
import { buildLines, type RawLine } from "./line-model"
import { reorderByColumns } from "./columns"
import { stripNoise, type PageLines } from "./noise"
import { classifyPage } from "./classify"
import { findImageRegions, type ImageRegion, type PdfOps } from "./figures"
import { textContentToFragments } from "./text-layer"
import { rasterizeRegion } from "./raster"
import { extractScannedPages, extractLocalOcrPages } from "./vision"
import { groupRows, findTableRowGroups } from "./table-rows"
import { MAX_IMPORT_PDF_PAGES } from "@/lib/import-validation"

/**
 * Reverse-import engine for PDFs: deterministic text-layer extraction with a
 * vision fallback for scanned/hybrid pages.
 *
 * Pipeline per document:
 * 1. Per page, extract the text layer → lines (with table-row protection
 *    and column reordering).
 * 2. Strip running headers/footers/page numbers across pages.
 * 3. Classify each page into import items (headings, paragraphs, lists,
 *    tables, math, code).
 * 4. Pages without usable text (scanned) go to the vision engine — rendered
 *    to PNG and reconstructed server-side — with per-page fallbacks; when
 *    `localOcr` is set they are instead (or additionally) recovered locally
 *    with Tesseract, with blank pages detected via ink analysis.
 * 5. Embedded figures are cropped to PNG files (never sent anywhere).
 *
 * Text-layer pages are processed entirely locally; only scanned pages are
 * uploaded for reconstruction (authenticated users only).
 */

/** Coarse stages reported while extraction runs (beyond per-page progress). */
export type PdfExtractionStage = "extracting" | "local-ocr"

export interface ExtractPdfStructureOptions {
  /** Called after each page is classified (1-based index, total). */
  onProgress?: (page: number, total: number) => void
  /** Called as coarse extraction stages advance (e.g. local OCR recovery). */
  onStage?: (stage: PdfExtractionStage, completed: number, total: number) => void
  /** Recover scanned/low-confidence pages locally (Tesseract) after text-layer extraction. Defaults to false. */
  localOcr?: boolean
  /** Allow figure rasterization (requires canvas; false in tests/SSR). */
  rasterizeFigures?: boolean
  /** Allow the vision fallback for scanned pages. Defaults to false. */
  useVision?: boolean
  /** Required for vision; matches the `/api/ocr` auth gate. */
  isAuthenticated?: boolean
  /** Called immediately before any scanned pages are sent for AI reconstruction. */
  onVisionStart?: (pageNumbers: number[]) => void
  signal?: AbortSignal
}

const FIGURE_OPS: PdfOps = {
  transform: OPS.transform,
  save: OPS.save,
  restore: OPS.restore,
  paintNamedImage: OPS.paintImageXObject,
  paintInlineImage: OPS.paintInlineImageXObject,
}

export interface PdfPageLike {
  getViewport(opts: { scale: number }): { width: number; height: number; scale: number; transform: number[] }
  getTextContent(): Promise<{ items: unknown[]; styles?: Record<string, { fontFamily?: string; vertical?: boolean }> }>
  getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[] }>
  render(opts: {
    canvasContext: CanvasRenderingContext2D
    viewport: { width: number; height: number; scale: number }
  }): { promise: Promise<void> }
}

interface PageResult {
  lines: RawLine[]
  pageHeight: number
  figures: ImageRegion[]
}

async function extractPage(page: PdfPageLike): Promise<PageResult> {
  const viewport = page.getViewport({ scale: 1 })
  const pageWidth = viewport.width
  const pageHeight = viewport.height

  const textContent = await page.getTextContent()
  const fragments = textContentToFragments(
    textContent.items as Parameters<typeof textContentToFragments>[0],
    viewport.transform,
    textContent.styles,
  )
  const lines = buildLines(fragments)

  // Protect table rows from column reordering (a 2-column table would
  // otherwise be read column-first), then reorder the rest.
  const tableGroups = findTableRowGroups(groupRows(lines))
  const tableSet = new Set(tableGroups.flatMap((g) => g.lines))
  const reordered = reorderByColumns(lines.filter((l) => !tableSet.has(l)), pageWidth)
  const merged = [...reordered, ...tableSet].sort((a, b) => a.y - b.y || a.minX - b.minX)

  // Figures: detect embedded images (best-effort; damaged PDFs skip).
  let figures: ImageRegion[] = []
  try {
    const opsList = await page.getOperatorList()
    const ops = opsList.fnArray.map((fn, i) => ({ fn, args: opsList.argsArray[i] as unknown[] }))
    figures = findImageRegions(ops, viewport.transform, FIGURE_OPS, { pageWidth, pageHeight })
  } catch {
    figures = []
  }

  return { lines: merged, pageHeight, figures }
}

/** Minimum letter density (letters/non-space chars) — catches jumbled glyph
 * layers and near-empty chrome without imposing a text-length floor, so
 * legitimate short pages (epigraphs, "See Figure 3") stay on the local
 * deterministic path instead of being shipped to the vision engine. */
const MIN_LETTER_RATIO = 0.12

interface TextQuality {
  usable: boolean
  confidence: "high" | "medium" | "low"
  warnings: string[]
}

function assessTextQuality(lines: RawLine[]): TextQuality {
  const text = lines.map((line) => line.text).join(" ")
  let letters = 0
  let nonSpace = 0
  let suspicious = 0
  for (const ch of text) {
    if (/\s/u.test(ch)) continue
    nonSpace++
    if (/\p{L}/u.test(ch)) letters++
    if (ch === "\uFFFD" || /[\uE000-\uF8FF]/u.test(ch)) suspicious++
  }

  if (nonSpace === 0) {
    return { usable: false, confidence: "low", warnings: ["No selectable text layer was found."] }
  }

  const letterRatio = letters / nonSpace
  const suspiciousRatio = suspicious / nonSpace
  const warnings: string[] = []
  if (suspiciousRatio > 0.01) warnings.push("The text layer contains unusual or replacement glyphs.")
  if (letterRatio < 0.35) warnings.push("The text layer contains little recognizable text.")
  if (lines.length === 0) warnings.push("The page has no usable text lines.")

  const usable = letterRatio >= MIN_LETTER_RATIO && suspiciousRatio <= 0.2
  const confidence = !usable || warnings.length > 1
    ? "low"
    : warnings.length === 1 || letterRatio < 0.5
      ? "medium"
      : "high"
  return { usable, confidence, warnings }
}

/**
 * Extract the import model for a PDF. Text-layer pages are processed
 * entirely in the browser; scanned pages (no usable text layer) are sent to
 * the vision engine when `useVision` + `isAuthenticated` are set.
 */
export async function extractPdfStructure(
  file: File,
  options?: ExtractPdfStructureOptions,
): Promise<PdfImportResult> {
  const rasterizeFigures = options?.rasterizeFigures ?? true
  const useVision = options?.useVision ?? false
  const isAuthenticated = options?.isAuthenticated ?? false
  const localOcr = options?.localOcr ?? false
  const onProgress = options?.onProgress
  const onStage = options?.onStage

  const data = await file.arrayBuffer()
  return withPdfDocument({ data }, async (loadedPdf) => {
  const pdf = loadedPdf as unknown as {
    numPages: number
    getPage: (n: number) => Promise<PdfPageLike>
  }
  const totalPages = pdf.numPages
  if (!Number.isInteger(totalPages) || totalPages < 1) throw new Error("PDF contains no readable pages")
  if (totalPages > MAX_IMPORT_PDF_PAGES) throw new Error(`PDF has too many pages (maximum ${MAX_IMPORT_PDF_PAGES})`)
  const title = file.name.replace(/\.pdf$/i, "")

  const pages: PageLines[] = []
  const figuresByPage = new Map<number, ImageRegion[]>()
  const pageByNumber = new Map<number, PdfPageLike>()
  const pageErrors = new Map<number, string>()
  for (let p = 1; p <= totalPages; p++) {
    if (options?.signal?.aborted) throw new DOMException("Import cancelled", "AbortError")
    try {
      const page = await pdf.getPage(p)
      pageByNumber.set(p, page)
      const result = await extractPage(page)
      pages.push({ pageNumber: p, pageHeight: result.pageHeight, lines: result.lines })
      figuresByPage.set(p, result.figures)
    } catch (error) {
      pageErrors.set(p, error instanceof Error ? error.message : "Page extraction failed")
      pages.push({ pageNumber: p, pageHeight: 0, lines: [] })
      figuresByPage.set(p, [])
    }
    onProgress?.(p, totalPages)
  }

  const cleaned = stripNoise(pages)

  // Text-layer usability drives both the engine labels and the scanned-page
  // selection; compute it once per page.
  const qualityByPage = new Map(cleaned.map((p) => [p.pageNumber, assessTextQuality(p.lines)]))

  const items: ImportItem[] = []
  const pageEngines: PdfPageInfo[] = []

  for (let p = 1; p <= totalPages; p++) {
    if (options?.signal?.aborted) throw new DOMException("Import cancelled", "AbortError")
    const pageLines = cleaned[p - 1]
    const textItems = classifyPage(pageLines.lines, p)
    items.push(...textItems)

    // A page with a usable text layer is fully handled deterministically.
    const quality = qualityByPage.get(p)!
    if (quality.usable) {
      pageEngines.push({
        number: p,
        engine: "text",
        ...(quality.confidence !== "high" ? { confidence: quality.confidence } : {}),
        ...(quality.warnings.length > 0 ? { warnings: quality.warnings } : {}),
      })
    }

    // Rasterize this page's figures; they carry the same page and y
    // coordinates as the text items, so the final sort interleaves them at
    // their reading position. Figures live on text pages too — they are
    // never sent anywhere.
    if (rasterizeFigures) {
      for (const region of figuresByPage.get(p) ?? []) {
        const page = pageByNumber.get(p)
        if (!page) continue
        const rasterized = await rasterizeRegion(page, region, p).catch(() => null)
        if (!rasterized) continue
        items.push({
          kind: "image",
          page: p,
          confidence: "medium",
          engine: "text",
          x: region.x,
          y: region.y,
          width: region.width,
          height: region.height,
          file: rasterized.file,
          preview: rasterized.preview,
        })
      }
    }
  }

  // Scanned pages: vision reconstruction with per-page fallbacks.
  if (useVision && isAuthenticated) {
    const scannedPages = cleaned
      .filter((pageLines) => !qualityByPage.get(pageLines.pageNumber)?.usable)
      .map((pageLines) => pageLines.pageNumber)

    if (scannedPages.length > 0) {
      options?.onVisionStart?.(scannedPages)
      const vision = await extractScannedPages(file, {
        pageNumbers: scannedPages,
        isAuthenticated,
        onProgress: (done, total) => onProgress?.(totalPages - total + done, totalPages),
        signal: options?.signal,
      })

      items.push(...vision.items)
      const blank = new Set(vision.blankPages)
      const failed = new Set(vision.failedPages)
      for (const p of scannedPages) {
        if (blank.has(p)) pageEngines.push({ number: p, engine: "blank" })
        else if (failed.has(p)) pageEngines.push({ number: p, engine: "failed" })
        else pageEngines.push({ number: p, engine: "vision" })
      }
    }
  }

  // Local OCR recovery: pages without a usable text layer (or where vision
  // failed) are rendered to PNG and read by Tesseract — plain paragraphs
  // only. Blank pages are detected via ink analysis and never OCRed.
  if (localOcr) {
    const engineSoFar = new Map(pageEngines.map((info) => [info.number, info.engine]))
    const scannedPages = cleaned
      .map((pageLines) => pageLines.pageNumber)
      .filter((p) => {
        const engine = engineSoFar.get(p)
        return engine === undefined || engine === "failed"
      })

    if (scannedPages.length > 0) {
      onStage?.("local-ocr", 0, scannedPages.length)
      const local = await extractLocalOcrPages(file, scannedPages, {
        signal: options?.signal,
        onProgress: (completed, total) => onStage?.("local-ocr", completed, total),
      })

      items.push(...local.items)
      const recoveredByPage = new Set(local.items.map((item) => item.page))
      const blank = new Set(local.blankPages)
      const failed = new Set(local.failedPages)
      for (const p of scannedPages) {
        if (recoveredByPage.has(p)) {
          pageEngines.push({
            number: p,
            engine: "local-ocr",
            confidence: "low",
            warnings: ["Recovered with local OCR; review the text carefully."],
          })
        } else if (blank.has(p)) {
          pageEngines.push({ number: p, engine: "blank", warnings: ["The page contains no visible content."] })
        } else if (!failed.has(p)) {
          pageEngines.push({ number: p, engine: "failed" })
        }
      }
    }
  }

  // Order by page, then vertical reading position: figures land between the
  // text items they sit among instead of after all of a page's prose.
  // Items without a y (vision output) sort to the end of their page. The
  // sort is stable, so equal-y items keep their extraction order. Note the
  // heuristic tradeoff: absolute y can misorder two-column layouts, but it
  // is strictly better than the previous page-only sort for the common
  // single-column case (figure above its caption stays above it).
  const xOf = (item: ImportItem): number => (item.kind === "image" ? item.x : 0)
  items.sort(
    (a, b) =>
      a.page - b.page
      || (a.y ?? Number.MAX_SAFE_INTEGER) - (b.y ?? Number.MAX_SAFE_INTEGER)
      || xOf(a) - xOf(b),
  )

  // Fill in any pages not classified above: usable-text pages default to
  // "text"; pages with no usable text and no vision result are "failed"
  // (they contributed nothing — the review UI surfaces them for a retry).
  const engineByPage = new Map(pageEngines.map((info) => [info.number, info.engine]))
  const pagesInfo: PdfPageInfo[] = []
  for (let p = 1; p <= totalPages; p++) {
    const engine = engineByPage.get(p)
    if (engine) {
      pagesInfo.push({ number: p, engine })
    } else {
      const quality = qualityByPage.get(p)
      pagesInfo.push({
        number: p,
        engine: quality?.usable ? "text" : "failed",
        ...(quality && quality.confidence !== "high" ? { confidence: quality.confidence } : {}),
        warnings: [
          ...(quality?.warnings ?? []),
          ...(pageErrors.has(p) ? [`Page extraction failed: ${pageErrors.get(p)}`] : []),
        ].filter(Boolean),
      })
    }
  }

  return { items, title, totalPages, pages: pagesInfo }
  }, { signal: options?.signal })
}
