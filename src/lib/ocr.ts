import Tesseract from "tesseract.js"
import { isImageFile } from "@/lib/validation"
import { logger } from "@/lib/client-logger"
import { ocrTextResponseSchema, postOcr } from "@/lib/ocr-request"

const PDF_TEXT_LAYER_THRESHOLD = 100

let worker: Tesseract.Worker | null = null
let workerInit: Promise<Tesseract.Worker> | null = null
let activeOcrJobs = 0
let idleTerminationTimer: ReturnType<typeof setTimeout> | null = null
let terminationRequested = false

export const OCR_WORKER_IDLE_MS = 60_000

function cancelIdleTermination(): void {
  if (idleTerminationTimer !== null) {
    clearTimeout(idleTerminationTimer)
    idleTerminationTimer = null
  }
}

async function terminateWorkerNow(): Promise<void> {
  cancelIdleTermination()
  terminationRequested = false
  const workerToTerminate = worker
  worker = null
  workerInit = null
  if (!workerToTerminate) return
  try {
    await workerToTerminate.terminate()
  } catch (error) {
    logger.warn("[ocr] Tesseract worker termination failed", {
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

export async function terminateOcrWorker(): Promise<void> {
  cancelIdleTermination()
  if (activeOcrJobs > 0) {
    terminationRequested = true
    return
  }
  await terminateWorkerNow()
}

function scheduleIdleTermination(): void {
  cancelIdleTermination()
  if (activeOcrJobs > 0 || (!worker && !workerInit)) return
  idleTerminationTimer = setTimeout(() => {
    idleTerminationTimer = null
    void terminateOcrWorker()
  }, OCR_WORKER_IDLE_MS)
}

async function getWorker(): Promise<Tesseract.Worker> {
  cancelIdleTermination()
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
  cancelIdleTermination()
  terminationRequested = false
  activeOcrJobs++
  try {
    const activeWorker = await getWorker()
    const { data } = await activeWorker.recognize(file)
    return data.text.trim()
  } finally {
    activeOcrJobs--
    if (activeOcrJobs === 0) {
      if (terminationRequested) await terminateWorkerNow()
      else scheduleIdleTermination()
    }
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => {
    void terminateOcrWorker()
  })
}

async function fetchServerOcr(file: File): Promise<string | null> {
  const data = await postOcr(file, ocrTextResponseSchema)
  return typeof data?.text === "string" ? data.text.trim() || null : null
}

export async function serverOcrImage(file: File): Promise<string | null> {
  return fetchServerOcr(file)
}

export async function serverPdfOcr(file: File): Promise<string | null> {
  return fetchServerOcr(file)
}

/**
 * Extract attachment text for the agent without loading Tesseract or rendering
 * scanned PDF pages in the browser. Attachments are intentionally strict: a
 * cloud OCR failure is surfaced to the user instead of producing partial,
 * device-dependent context for an agent turn.
 */
export async function extractAgentAttachmentText(file: File): Promise<string> {
  if (isImageFile(file)) {
    const text = await serverOcrImage(file)
    if (text) return text
    throw new Error("Could not extract text from this image. Please try another file.")
  }

  if (file.name.toLowerCase().endsWith(".pdf")) {
    const { extractTextFromPdf } = await import("@/lib/pdf-extract")
    const result = await extractTextFromPdf(file)
    const textLayer = result.pages.map((page) => page.text).filter(Boolean).join("\n\n").trim()
    if (textLayer.length > PDF_TEXT_LAYER_THRESHOLD) return textLayer

    const text = await serverPdfOcr(file)
    if (text) return text
    throw new Error("Could not extract text from this scanned PDF. Please try another file.")
  }

  return extractFileText(file)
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
  try {
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("Canvas 2D context unavailable")
    if (typeof ctx.fillRect === "function") {
      ctx.fillStyle = "#ffffff"
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    }
    await pdfPage.render({ canvasContext: ctx, viewport }).promise
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((value) => value ? resolve(value) : reject(new Error("Canvas toBlob failed")), "image/png")
    })
    return ocrImage(new File([blob], "page.png", { type: "image/png" }))
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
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

    const { withPdfDocument } = await import("@/lib/pdfjs-setup")
    return withPdfDocument({ data: await file.arrayBuffer() }, async (pdf) => {
      const ocrResults: string[] = []
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i)
        ocrResults.push(await ocrPdfPage(page))
      }
      return ocrResults.join("\n\n")
    })
  }

  if (name.endsWith(".docx")) {
    const { extractDocx } = await import("./docx-extract")
    const result = await extractDocx(file)
    return result.items.map((item) => {
      switch (item.kind) {
        case "heading": return `${"#".repeat(item.level)} ${item.text}`
        case "paragraph": return item.text
        case "list": return item.items.map((entry, index) => `${item.ordered ? `${index + 1}.` : "-"} ${entry}`).join("\n")
        case "code": return item.code
        case "blockquote": return `> ${item.text}`
        case "footnote": return `[${item.label ?? "Footnote"}] ${item.text}`
        case "table": return [...(item.headers.length > 0 ? [item.headers] : []), ...item.rows].map((row) => row.join(" | ")).join("\n")
        case "math": return item.expression
        case "image": return item.caption ? `[Image: ${item.caption}]` : "[Image]"
        case "hr": return "---"
        case "pagebreak": return ""
      }
    }).filter(Boolean).join("\n\n")
  }

  throw new Error(`Unsupported file type: ${file.type || name}`)
}
