import type { ImportItem } from "@/lib/import-model"

/**
 * Vision fallback for scanned/hybrid PDFs.
 *
 * Pages without a usable text layer are rendered to PNGs in the browser and
 * sent to `/api/ocr?mode=blocks` one at a time; the server reconstructs each
 * page as an import model. Blank pages are detected locally via ink analysis
 * and never sent. Requests run with bounded concurrency and honor 429
 * backoff, matching the existing OCR client behavior.
 */

export interface ExtractScannedPagesOptions {
  /** 1-based page numbers to reconstruct. */
  pageNumbers: number[]
  /** Server OCR requires authentication (matches `/api/ocr`). */
  isAuthenticated: boolean
  /** Called as pages finish (done, total). */
  onProgress?: (done: number, total: number) => void
  signal?: AbortSignal
}

export interface ScannedPagesResult {
  items: ImportItem[]
  /** Pages detected as blank (no ink) — skipped without a request. */
  blankPages: number[]
  /** Pages where every reconstruction attempt failed. */
  failedPages: number[]
}

const MAX_CONCURRENCY = 2
const MAX_ATTEMPTS = 3
const BASE_DELAY_MS = 1000
const MAX_RETRY_DELAY_MS = 10_000
const BLANK_INK_RATIO = 0.005
const INK_SAMPLE_STEP = 8
const VISION_PAGE_SCALE = 1.5

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function isRetryableStatus(status: number | undefined): boolean {
  return status === 429 || (typeof status === "number" && status >= 500)
}

function parseRetryAfter(headers: Headers | undefined): number | null {
  const raw = headers?.get("retry-after")
  if (!raw) return null
  const seconds = Number.parseInt(raw, 10)
  if (!Number.isNaN(seconds)) return seconds
  const date = Date.parse(raw)
  if (!Number.isNaN(date)) return Math.max(1, Math.ceil((date - Date.now()) / 1000))
  return null
}

export interface PagePng {
  blob: Blob
  inkRatio: number
}

export async function renderPageToPng(page: unknown, scale = VISION_PAGE_SCALE): Promise<PagePng> {
  const pdfPage = page as {
    getViewport: (opts: { scale: number }) => { width: number; height: number }
    render: (opts: {
      canvasContext: CanvasRenderingContext2D
      viewport: { width: number; height: number }
    }) => { promise: Promise<void> }
  }
  const viewport = pdfPage.getViewport({ scale })
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(viewport.width))
  canvas.height = Math.max(1, Math.round(viewport.height))
  try {
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("Canvas 2D context unavailable")
    await pdfPage.render({ canvasContext: ctx, viewport }).promise

  // Ink analysis on a sampled grid — blank pages are never sent to the API.
    let nonWhite = 0
    let sampled = 0
    try {
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      for (let y = 0; y < canvas.height; y += INK_SAMPLE_STEP) {
        for (let x = 0; x < canvas.width; x += INK_SAMPLE_STEP) {
          const i = (y * canvas.width + x) * 4
          sampled++
          if (data[i] < 245 || data[i + 1] < 245 || data[i + 2] < 245) nonWhite++
        }
      }
    } catch {
      // getImageData can fail on tainted canvases; assume non-blank.
      sampled = 1
      nonWhite = 1
    }

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Canvas toBlob failed"))), "image/png")
    })
    return { blob, inkRatio: sampled > 0 ? nonWhite / sampled : 1 }
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

export interface LocalOcrPagesResult {
  items: ImportItem[]
  blankPages: number[]
  failedPages: number[]
}

/**
 * OCR pages locally with Tesseract. This deliberately returns plain
 * paragraphs: a local OCR engine is useful for recovering readable text, but
 * should not invent structure that the user has not reviewed yet.
 */
export async function extractLocalOcrPages(
  file: File,
  pageNumbers: number[],
  options?: { onProgress?: (done: number, total: number) => void; signal?: AbortSignal },
): Promise<LocalOcrPagesResult> {
  const result: LocalOcrPagesResult = { items: [], blankPages: [], failedPages: [] }
  if (pageNumbers.length === 0) return result

  const { withPdfDocument } = await import("@/lib/pdfjs-setup")
  const { ocrImage } = await import("@/lib/ocr")
  return withPdfDocument({ data: await file.arrayBuffer() }, async (loadedPdf) => {
    const pdf = loadedPdf as unknown as { getPage: (n: number) => Promise<unknown> }
    let completed = 0
    for (const pageNumber of pageNumbers) {
      if (options?.signal?.aborted) throw new DOMException("Import cancelled", "AbortError")
      try {
        const page = await pdf.getPage(pageNumber)
        const { blob, inkRatio } = await renderPageToPng(page, 1.5)
        if (inkRatio < BLANK_INK_RATIO) {
          result.blankPages.push(pageNumber)
        } else {
          const text = (await ocrImage(new File([blob], `page-${pageNumber}.png`, { type: "image/png" }))).trim()
          if (text) {
            result.items.push({ kind: "paragraph", page: pageNumber, confidence: "low", engine: "local-ocr", text })
          } else {
            result.failedPages.push(pageNumber)
          }
        }
      } catch {
        if (options?.signal?.aborted) throw new DOMException("Import cancelled", "AbortError")
        result.failedPages.push(pageNumber)
      }
      completed++
      options?.onProgress?.(completed, pageNumbers.length)
    }
    return result
  }, { signal: options?.signal })
}

/** POST one page image for structured reconstruction, with retry/backoff. */
async function postBlocksRequest(blob: Blob): Promise<ImportItem[] | null> {
  const formData = new FormData()
  formData.append("file", new File([blob], "page.png", { type: "image/png" }))
  formData.append("mode", "blocks")

  let delay = BASE_DELAY_MS
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch("/api/ocr", {
        method: "POST",
        body: formData,
        credentials: "same-origin",
      })
      if (res.ok) {
        const data = await res.json() as { items?: unknown }
        if (Array.isArray(data.items)) return data.items as ImportItem[]
        return null
      }
      if (attempt < MAX_ATTEMPTS && isRetryableStatus(res.status)) {
        const retryAfter = parseRetryAfter(res.headers)
        await sleep(retryAfter !== null
          ? Math.min(retryAfter * 1000, MAX_RETRY_DELAY_MS)
          : delay)
        delay = Math.min(delay * 2, MAX_RETRY_DELAY_MS)
        continue
      }
      return null
    } catch {
      if (attempt < MAX_ATTEMPTS) {
        await sleep(delay)
        delay = Math.min(delay * 2, MAX_RETRY_DELAY_MS)
        continue
      }
      return null
    }
  }
  return null
}

/** Plain-text OCR fallback for a page whose blocks reconstruction failed. */
async function postTextRequest(blob: Blob): Promise<string | null> {
  const formData = new FormData()
  formData.append("file", new File([blob], "page.png", { type: "image/png" }))

  try {
    const res = await fetch("/api/ocr", {
      method: "POST",
      body: formData,
      credentials: "same-origin",
    })
    if (!res.ok) return null
    const data = await res.json() as { text?: string }
    return typeof data.text === "string" ? data.text.trim() || null : null
  } catch {
    return null
  }
}

export async function extractScannedPages(
  file: File,
  options: ExtractScannedPagesOptions,
): Promise<ScannedPagesResult> {
  const result: ScannedPagesResult = { items: [], blankPages: [], failedPages: [] }
  if (!options.isAuthenticated || options.pageNumbers.length === 0) {
    if (!options.isAuthenticated) result.failedPages.push(...options.pageNumbers)
    return result
  }

  const { withPdfDocument } = await import("@/lib/pdfjs-setup")
  return withPdfDocument({ data: await file.arrayBuffer() }, async (loadedPdf) => {
  const pdf = loadedPdf as unknown as { getPage: (n: number) => Promise<unknown> }

  const queue = [...options.pageNumbers]
  let completed = 0
  const total = queue.length

  const stamp = (pageNumber: number, items: ImportItem[]): ImportItem[] =>
    items.map((item) => ({ ...item, page: pageNumber, engine: "vision" as const }))

  const worker = async (): Promise<void> => {
    while (queue.length > 0) {
      if (options.signal?.aborted) throw new DOMException("Import cancelled", "AbortError")
      const pageNumber = queue.shift()!
      try {
        const page = await pdf.getPage(pageNumber)
        const { blob, inkRatio } = await renderPageToPng(page)

        if (inkRatio < BLANK_INK_RATIO) {
          result.blankPages.push(pageNumber)
        } else {
          const blocks = await postBlocksRequest(blob)
          if (blocks !== null) {
            result.items.push(...stamp(pageNumber, blocks))
          } else {
            // Fallback: plain-text OCR so the page stays importable.
            const text = await postTextRequest(blob)
            if (text) {
              result.items.push({
                kind: "paragraph",
                page: pageNumber,
                confidence: "low",
                engine: "vision",
                text,
              })
            } else {
              result.failedPages.push(pageNumber)
            }
          }
        }
      } catch {
        if (options.signal?.aborted) throw new DOMException("Import cancelled", "AbortError")
        result.failedPages.push(pageNumber)
      }
      completed++
      options.onProgress?.(completed, total)
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(MAX_CONCURRENCY, total) }, () => worker()),
  )

  result.items.sort((a, b) => a.page - b.page)
  return result
  }, { signal: options.signal })
}
