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

export async function serverOcrImage(file: File): Promise<string | null> {
  try {
    const formData = new FormData()
    formData.append("file", file)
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

export async function extractFileText(file: File): Promise<string> {
  const name = file.name.toLowerCase()

  if (isImageFile(file)) {
    return ocrImage(file)
  }

  if (name.endsWith(".pdf")) {
    const pdfjs = await getPdfjs()
    const arrayBuffer = await file.arrayBuffer()
    const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise
    let totalText = ""

    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i)
      const textContent = await page.getTextContent()
      const text = textContent.items
        .map((item) => ("str" in item ? (item as { str: string }).str : ""))
        .join(" ")
      totalText += text + "\n"
    }

    const trimmed = totalText.trim()
    if (trimmed.length > 100) return trimmed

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
