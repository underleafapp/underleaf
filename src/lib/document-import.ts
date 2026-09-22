import { importModelToPlateValue } from "@/lib/import-model-to-plate"
import {
  type DocumentImportResult,
  type ImportPageStatus,
  type PdfPageInfo,
  type ImportItem,
  type ImportSource,
} from "@/lib/import-model"
import { extractDocx, type DocxExtractionOptions } from "@/lib/docx-extract"
import { extractPdfStructure, type ExtractPdfStructureOptions } from "@/lib/pdf-import"
import { validateImportFile } from "@/lib/import-validation"

export type ImportStage = "validating" | "extracting" | "local-ocr" | "ready"

export interface ImportProgress {
  source?: ImportSource
  stage: ImportStage
  completed: number
  total: number
}

const IMPORT_STAGE_LABELS: Record<ImportStage, string> = {
  validating: "Validating file…",
  extracting: "Extracting structure…",
  "local-ocr": "Recovering scanned text…",
  ready: "Finishing up…",
}

/** Human-readable toast copy for an import progress event. */
export function describeImportProgress(progress: ImportProgress): string {
  const label = IMPORT_STAGE_LABELS[progress.stage]
  if (progress.total > 1) return `${label} ${Math.round((progress.completed / progress.total) * 100)}%`
  return label
}

export interface DocumentImportOptions {
  signal?: AbortSignal
  /** Local OCR is enabled by default for scanned/low-confidence PDF pages. */
  localOcr?: boolean
  onProgress?: (progress: ImportProgress) => void
  onCloudOcrRequired?: (pageNumbers: number[]) => void
}

export interface CloudOcrResult {
  items: ImportItem[]
  blankPages: number[]
  failedPages: number[]
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Import cancelled", "AbortError")
}

function itemId(source: ImportSource, index: number): string {
  return `${source}-item-${index + 1}`
}

const PAGE_STATUS_BY_ENGINE: Record<PdfPageInfo["engine"], ImportPageStatus> = {
  text: "text",
  docx: "docx",
  "local-ocr": "local-ocr",
  vision: "cloud-vision",
  blank: "blank",
  failed: "failed",
}

function pageStatus(page: PdfPageInfo): ImportPageStatus {
  return page.status ?? PAGE_STATUS_BY_ENGINE[page.engine]
}

function withSource(result: DocumentImportResult): DocumentImportResult {
  const items = result.items.map((item, index) => ({
    ...item,
    id: item.id ?? itemId(result.source, index),
    source: item.source ?? result.source,
  }))
  const warnings = result.warnings ?? []
  const pages = result.pages.map((page) => ({
    ...page,
    status: pageStatus(page),
  }))
  const content = importModelToPlateValue(items, { insertPageBreaks: result.source === "pdf" })
  const imageCount = content.filter((node) => (node as { type?: string }).type === "img").length
  return {
    ...result,
    items,
    pages,
    warnings,
    stats: {
      itemCount: items.length,
      pageCount: result.totalPages,
      nodeCount: content.length,
      imageCount,
      warningCount: warnings.length,
      ...(result.stats?.durationMs !== undefined ? { durationMs: result.stats.durationMs } : {}),
    },
  }
}

/** Shared entry point used by both routes and all file-input/drop flows. */
export async function importDocument(file: File, options?: DocumentImportOptions): Promise<DocumentImportResult> {
  const started = performance.now()
  options?.onProgress?.({ source: "pdf", stage: "validating", completed: 0, total: 1 })
  const validation = await validateImportFile(file, options?.signal)
  if (validation.error) throw new Error(validation.error)
  const source = validation.source
  options?.onProgress?.({ source, stage: "validating", completed: 1, total: 1 })
  throwIfAborted(options?.signal)

  let result: DocumentImportResult
  if (source === "docx") {
    const docxOptions: DocxExtractionOptions = {
      signal: options?.signal,
      onProgress: (_stage, progress) => options?.onProgress?.({ source, stage: "extracting", completed: progress, total: 1 }),
    }
    result = await extractDocx(file, docxOptions)
  } else {
    const extractOptions: ExtractPdfStructureOptions = {
      signal: options?.signal,
      rasterizeFigures: true,
      useVision: false,
      isAuthenticated: false,
      localOcr: options?.localOcr !== false,
      onProgress: (page, total) => options?.onProgress?.({ source, stage: "extracting", completed: page, total }),
      onStage: (stage, completed, total) => options?.onProgress?.({ source, stage, completed, total }),
    }
    result = { source, ...(await extractPdfStructure(file, extractOptions)) }

    // Pages local recovery could not read are the candidates for optional
    // authenticated cloud OCR reconstruction.
    if (options?.localOcr !== false) {
      const failedPages = result.pages.filter((page) => page.engine === "failed").map((page) => page.number)
      if (failedPages.length > 0) {
        options?.onCloudOcrRequired?.(failedPages)
        result.warnings = [
          ...(result.warnings ?? []),
          { code: "cloud-ocr-consent-required", severity: "info", message: `${failedPages.length} page(s) need optional cloud OCR reconstruction.` },
        ]
      }
    }
  }

  throwIfAborted(options?.signal)
  result.stats = { ...(result.stats ?? { itemCount: 0, pageCount: result.totalPages, nodeCount: 0, imageCount: 0, warningCount: 0 }), durationMs: Math.round(performance.now() - started) }
  options?.onProgress?.({ source, stage: "ready", completed: 1, total: 1 })
  return withSource(result)
}

/** Normalize the response from the existing authenticated cloud OCR path. */
export function mergeCloudOcrResult(
  result: DocumentImportResult,
  cloud: CloudOcrResult,
  pageNumbers: number[],
): DocumentImportResult {
  const pageSet = new Set(pageNumbers)
  const blankPages = new Set(cloud.blankPages)
  const failedPages = new Set(cloud.failedPages)
  const items = [...result.items.filter((item) => !pageSet.has(item.page)), ...cloud.items]
    .map((item, index) => ({ ...item, source: "pdf" as const, id: item.id ?? itemId("pdf", index) }))
    .sort((a, b) => a.page - b.page || (a.y ?? Number.MAX_SAFE_INTEGER) - (b.y ?? Number.MAX_SAFE_INTEGER))
  const pages = result.pages.map((page) => {
    if (!pageSet.has(page.number)) return page
    if (blankPages.has(page.number)) {
      return { ...page, engine: "blank" as const, status: "blank" as const, confidence: "low" as const }
    }
    if (failedPages.has(page.number)) {
      return { ...page, engine: "failed" as const, status: "failed" as const, confidence: "low" as const }
    }
    return { ...page, engine: "vision" as const, status: "cloud-vision" as const, confidence: "medium" as const }
  })
  return withSource({ ...result, items, pages })
}
