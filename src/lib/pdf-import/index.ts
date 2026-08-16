import { pdfjs } from "react-pdf"
import { OPS } from "pdfjs-dist"
import type { ImportItem, PdfImportResult, PdfPageInfo } from "@/lib/import-model"
import { buildLines, type RawLine } from "./line-model"
import { reorderByColumns } from "./columns"
import { stripNoise, type PageLines } from "./noise"
import { classifyPage } from "./classify"
import { findImageRegions, type ImageRegion, type PdfOps } from "./figures"
import { textContentToFragments } from "./text-layer"
import { rasterizeRegion } from "./raster"
import { extractScannedPages } from "./vision"
import { groupRows, findTableRowGroups } from "./table-rows"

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
 *    to PNG and reconstructed server-side — with per-page fallbacks.
 * 5. Embedded figures are cropped to PNG files (never sent anywhere).
 *
 * Text-layer pages are processed entirely locally; only scanned pages are
 * uploaded for reconstruction (authenticated users only).
 */

export interface ExtractPdfStructureOptions {
  /** Called after each page is classified (1-based index, total). */
  onProgress?: (page: number, total: number) => void
  /** Allow figure rasterization (requires canvas; false in tests/SSR). */
  rasterizeFigures?: boolean
  /** Allow the vision fallback for scanned pages. Defaults to false. */
  useVision?: boolean
  /** Required for vision; matches the `/api/ocr` auth gate. */
  isAuthenticated?: boolean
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
  getTextContent(): Promise<{ items: unknown[] }>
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
  const fragments = textContentToFragments(textContent.items as Parameters<typeof textContentToFragments>[0])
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

/** Minimum total text chars for a page's text layer to be usable. */
const MIN_USABLE_TEXT_CHARS = 100
/** Minimum letter density (letters/characters) — catches jumbled glyph layers. */
const MIN_LETTER_RATIO = 0.35

function hasUsableText(lines: RawLine[]): boolean {
  const text = lines.map((l) => l.text).join(" ")
  if (text.length < MIN_USABLE_TEXT_CHARS) return false
  let letters = 0
  for (const ch of text) {
    if (/[a-zA-Z]/.test(ch)) letters++
  }
  return letters / text.length >= MIN_LETTER_RATIO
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
  const onProgress = options?.onProgress

  const data = await file.arrayBuffer()
  const pdf = await pdfjs.getDocument({ data }).promise as {
    numPages: number
    getPage: (n: number) => Promise<PdfPageLike>
  }
  const totalPages = pdf.numPages
  const title = file.name.replace(/\.pdf$/i, "")

  const pages: PageLines[] = []
  const figuresByPage = new Map<number, ImageRegion[]>()
  for (let p = 1; p <= totalPages; p++) {
    const page = await pdf.getPage(p)
    const result = await extractPage(page)
    pages.push({ pageNumber: p, pageHeight: result.pageHeight, lines: result.lines })
    figuresByPage.set(p, result.figures)
    onProgress?.(p, totalPages)
  }

  const cleaned = stripNoise(pages)

  const items: ImportItem[] = []
  const pageEngines: PdfPageInfo[] = []

  for (let p = 1; p <= totalPages; p++) {
    const pageLines = cleaned[p - 1]
    const textItems = classifyPage(pageLines.lines, p)
    items.push(...textItems)

    // A page with a usable text layer is fully handled deterministically.
    const usable = hasUsableText(pageLines.lines)
    if (usable) {
      pageEngines.push({ number: p, engine: "text" })
    }

    // Rasterize this page's figures and append them after its text items.
    // Figures live on text pages too — they are never sent anywhere.
    if (rasterizeFigures) {
      for (const region of figuresByPage.get(p) ?? []) {
        const page = await pdf.getPage(p)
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
      .filter((pageLines) => !hasUsableText(pageLines.lines))
      .map((pageLines) => pageLines.pageNumber)

    if (scannedPages.length > 0) {
      const vision = await extractScannedPages(file, {
        pageNumbers: scannedPages,
        isAuthenticated,
        onProgress: (done, total) => onProgress?.(totalPages - total + done, totalPages),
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

  // Order by page (stable) — vision items land in reading position.
  items.sort((a, b) => a.page - b.page)

  // Fill in any pages not classified above: usable-text pages default to
  // "text"; pages with no usable text and no vision result are "failed"
  // (they contributed nothing — the review UI surfaces them for a retry).
  const engineByPage = new Map(pageEngines.map((info) => [info.number, info.engine]))
  const usableByPage = new Map(cleaned.map((p) => [p.pageNumber, hasUsableText(p.lines)]))
  const pagesInfo: PdfPageInfo[] = []
  for (let p = 1; p <= totalPages; p++) {
    const engine = engineByPage.get(p)
    if (engine) {
      pagesInfo.push({ number: p, engine })
    } else {
      pagesInfo.push({ number: p, engine: usableByPage.get(p) ? "text" : "failed" })
    }
  }

  return { items, title, totalPages, pages: pagesInfo }
}
