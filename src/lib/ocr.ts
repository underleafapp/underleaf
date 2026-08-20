import Tesseract from "tesseract.js"
import { isImageFile } from "@/lib/validation"

async function getPdfjs() {
  const [{ pdfjs }, { ensurePdfjsWorker }] = await Promise.all([
    import("react-pdf"),
    import("@/lib/pdfjs-setup"),
  ])
  ensurePdfjsWorker()
  return pdfjs
}

const MAX_OCR_ATTEMPTS = 3
const OCR_BASE_DELAY_MS = 1000
const OCR_MAX_RETRY_DELAY_MS = 10_000
const PDF_TEXT_LAYER_THRESHOLD = 100

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function isRetryableStatus(status: number | undefined): boolean {
  return status === 429 || (typeof status === "number" && status >= 500)
}

function parseRetryAfter(headers: Headers | undefined): number | null {
  const raw = headers?.get("retry-after")?.trim()
  if (!raw) return null

  if (/^\d+$/.test(raw)) {
    const seconds = Number(raw)
    return Number.isSafeInteger(seconds) ? seconds : null
  }

  const isHttpDate = /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun),\s\d{2}\s(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s\d{4}\s\d{2}:\d{2}:\d{2}\sGMT$/.test(raw)
  if (!isHttpDate) return null

  const date = Date.parse(raw)
  if (!Number.isNaN(date)) return Math.max(1, Math.ceil((date - Date.now()) / 1000))
  return null
}

let worker: Tesseract.Worker | null = null
let workerInit: Promise<Tesseract.Worker> | null = null

async function getWorker(): Promise<Tesseract.Worker> {
  if (worker) return worker
  if (!workerInit) {
    workerInit = Tesseract.createWorker("eng").then((w) => {
      worker = w
      return w
    }).catch((err) => {
      workerInit = null
      throw err
    })
  }
  return workerInit
}

export async function ocrImage(file: File): Promise<string> {
  const w = await getWorker()
  const { data } = await w.recognize(file)
  return data.text.trim()
}

async function fetchServerOcr(file: File): Promise<string | null> {
  const formData = new FormData()
  formData.append("file", file)
  let delay = OCR_BASE_DELAY_MS

  for (let attempt = 1; attempt <= MAX_OCR_ATTEMPTS; attempt++) {
    try {
      const res = await fetch("/api/ocr", {
        method: "POST",
        body: formData,
        credentials: "same-origin",
      })
      if (res.ok) {
        const data = await res.json() as { text?: string }
        return typeof data.text === "string" ? data.text.trim() || null : null
      }

      // Retry rate limits (429) and server errors (5xx) with exponential backoff,
      // honoring Retry-After when present. Other 4xx errors are permanent.
      if (attempt < MAX_OCR_ATTEMPTS && isRetryableStatus(res.status)) {
        const retryAfter = parseRetryAfter(res.headers)
        const backoff = retryAfter !== null
          ? Math.min(retryAfter * 1000, OCR_MAX_RETRY_DELAY_MS)
          : delay
        await sleep(backoff)
        delay = Math.min(delay * 2, OCR_MAX_RETRY_DELAY_MS)
        continue
      }
      return null
    } catch {
      if (attempt < MAX_OCR_ATTEMPTS) {
        await sleep(delay)
        delay = Math.min(delay * 2, OCR_MAX_RETRY_DELAY_MS)
        continue
      }
      return null
    }
  }

  return null
}

export async function serverOcrImage(file: File): Promise<string | null> {
  return fetchServerOcr(file)
}

export async function serverPdfOcr(file: File): Promise<string | null> {
  return fetchServerOcr(file)
}

export async function enrichImageBlock(file: File, isAuthenticated: boolean): Promise<{ description?: string; ocrText?: string }> {
  try {
    if (isAuthenticated) {
      const serverText = await serverOcrImage(file)
      if (serverText) {
        return {
          description: serverText,
          ocrText: serverText,
        }
      }
    }

    // Fallback to Tesseract.js for unauthenticated users or when server vision OCR is unavailable
    const localText = await ocrImage(file).catch(() => "")
    if (localText) {
      return {
        description: `Image contains text: "${localText.length > 150 ? localText.slice(0, 150) + "..." : localText}"`,
        ocrText: localText,
      }
    }
  } catch {
    // Ignore OCR failures gracefully
  }

  return {}
}

async function ocrPdfPage(page: unknown, scale = 2): Promise<string> {
  const pdfPage = page as { getViewport: (opts: { scale: number }) => { width: number; height: number }; render: (opts: { canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number } }) => { promise: Promise<void> } }
  const viewport = pdfPage.getViewport({ scale })
  const canvas = document.createElement("canvas")
  canvas.width = viewport.width
  canvas.height = viewport.height
  const ctx = canvas.getContext("2d")!
  await pdfPage.render({ canvasContext: ctx, viewport }).promise
  const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), "image/png"))
  const file = new File([blob], "page.png", { type: "image/png" })
  return ocrImage(file)
}

export interface ExtractFileTextOptions {
  useServerOcr?: boolean
}

export async function extractFileText(file: File, opts?: ExtractFileTextOptions): Promise<string> {
  const name = file.name.toLowerCase()

  if (isImageFile(file)) {
    return ocrImage(file)
  }

  if (name.endsWith(".pdf")) {
    // Structured extraction (headings, line grouping) via the text layer when available
    const { extractTextFromPdf } = await import("@/lib/pdf-extract")
    const result = await extractTextFromPdf(file)
    const extracted = result.pages.map((p) => p.text).filter(Boolean).join("\n\n").trim()
    if (extracted.length > PDF_TEXT_LAYER_THRESHOLD) return extracted

    // Scanned (image-only) PDF — no text layer. Try server AI OCR first, then local Tesseract.
    if (opts?.useServerOcr) {
      const serverText = await serverPdfOcr(file)
      if (serverText) return serverText
    }

    const pdfjs = await getPdfjs()
    const arrayBuffer = await file.arrayBuffer()
    const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise
    const ocrResults: string[] = []
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i)
      const text = await ocrPdfPage(page)
      ocrResults.push(text)
    }
    return ocrResults.join("\n\n")
  }

  if (name.endsWith(".docx")) {
    const { extractDocx } = await import("./docx-extract")
    const result = await extractDocx(file)
    return result.sections
      .map((s) => (s.heading ? `## ${s.heading}\n${s.content}` : s.content))
      .join("\n\n")
  }

  throw new Error(`Unsupported file type: ${file.type || name}`)
}
