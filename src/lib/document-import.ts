import { importModelToBlocks } from "@/lib/import-model-to-blocks"
import {
  type DocumentImportResult,
  type ImportItem,
  type ImportSource,
} from "@/lib/import-model"
import { extractDocx, type DocxExtractionOptions } from "@/lib/docx-extract"
import { extractPdfStructure, type ExtractPdfStructureOptions } from "@/lib/pdf-import"
import { extractLocalOcrPages } from "@/lib/pdf-import/vision"
import { validateImportFile } from "@/lib/import-validation"

export interface DocumentImportOptions {
  signal?: AbortSignal
  /** Local OCR is enabled by default for scanned/low-confidence PDF pages. */
  localOcr?: boolean
  onProgress?: (progress: {
    source: ImportSource
    stage: "validating" | "extracting" | "local-ocr" | "ready"
    completed: number
    total: number
  }) => void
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

function withSource(result: DocumentImportResult): DocumentImportResult {
  const items = result.items.map((item, index) => ({
    ...item,
    id: item.id ?? itemId(result.source, index),
    source: item.source ?? result.source,
  }))
  const warnings = result.warnings ?? []
  const pages = result.pages.map((page) => ({
    ...page,
    status: page.status ?? (page.engine === "vision" ? "cloud-vision" : page.engine === "local-ocr" ? "local-ocr" : page.engine === "docx" ? "docx" : page.engine === "blank" ? "blank" : page.engine === "failed" ? "failed" : "text"),
  }))
  const blocks = importModelToBlocks(items, { insertPageBreaks: result.source === "pdf" })
  const imageCount = blocks.filter((block) => block.type === "image").length
  return {
    ...result,
    items,
    pages,
    warnings,
    stats: {
      itemCount: items.length,
      pageCount: result.totalPages,
      blockCount: blocks.length,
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
    const pdfOptions: ExtractPdfStructureOptions = {
      signal: options?.signal,
      rasterizeFigures: true,
      useVision: false,
      isAuthenticated: false,
      onProgress: (page, total) => options?.onProgress?.({ source, stage: "extracting", completed: page, total }),
    }
    result = { source, ...(await extractPdfStructure(file, pdfOptions)) }

    const failedPages = result.pages.filter((page) => page.engine === "failed").map((page) => page.number)
    if (options?.localOcr !== false && failedPages.length > 0) {
      options?.onProgress?.({ source, stage: "local-ocr", completed: 0, total: failedPages.length })
      const local = await extractLocalOcrPages(file, failedPages, {
        signal: options?.signal,
        onProgress: (completed, total) => options?.onProgress?.({ source, stage: "local-ocr", completed, total }),
      })
      result.items = [...result.items, ...local.items].sort((a, b) => a.page - b.page || (a.y ?? Number.MAX_SAFE_INTEGER) - (b.y ?? Number.MAX_SAFE_INTEGER))
      const localByPage = new Map(local.items.map((item) => [item.page, item]))
      result.pages = result.pages.map((page) => {
        if (local.blankPages.includes(page.number)) return { ...page, engine: "blank", status: "blank", warnings: ["The page contains no visible content."] }
        if (localByPage.has(page.number)) return { ...page, engine: "local-ocr", status: "local-ocr", confidence: "low", warnings: ["Recovered with local OCR; review the text carefully."] }
        return page
      })
      const remaining = local.failedPages.length
      if (remaining > 0) {
        options?.onCloudOcrRequired?.(local.failedPages)
        result.warnings = [
          ...(result.warnings ?? []),
          { code: "cloud-ocr-consent-required", severity: "info", message: `${remaining} page(s) need optional cloud OCR reconstruction.`, },
        ]
      }
    }
  }

  throwIfAborted(options?.signal)
  result.stats = { ...(result.stats ?? { itemCount: 0, pageCount: result.totalPages, blockCount: 0, imageCount: 0, warningCount: 0 }), durationMs: Math.round(performance.now() - started) }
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
  const items = [...result.items.filter((item) => !pageSet.has(item.page)), ...cloud.items]
    .map((item, index) => ({ ...item, source: "pdf" as const, id: item.id ?? itemId("pdf", index) }))
    .sort((a, b) => a.page - b.page || (a.y ?? Number.MAX_SAFE_INTEGER) - (b.y ?? Number.MAX_SAFE_INTEGER))
  const pages = result.pages.map((page) => pageSet.has(page.number)
    ? {
        ...page,
        engine: cloud.blankPages.includes(page.number) ? "blank" as const : cloud.failedPages.includes(page.number) ? "failed" as const : "vision" as const,
        status: cloud.blankPages.includes(page.number) ? "blank" as const : cloud.failedPages.includes(page.number) ? "failed" as const : "cloud-vision" as const,
        confidence: cloud.failedPages.includes(page.number) || cloud.blankPages.includes(page.number) ? "low" as const : "medium" as const,
      }
    : page)
  return withSource({ ...result, items, pages })
}
