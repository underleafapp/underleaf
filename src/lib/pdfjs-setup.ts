import { pdfjs } from "react-pdf"
import { logger } from "@/lib/client-logger"

type PdfDocument = Awaited<ReturnType<typeof pdfjs.getDocument>["promise"]>

export interface PdfDocumentLifecycleOptions {
  signal?: AbortSignal
}

export function ensurePdfjsWorker(): void {
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs"
}

function abortError(): DOMException {
  return new DOMException("PDF operation cancelled", "AbortError")
}

/** Own a PDF.js loading task and document for one complete operation. */
export async function withPdfDocument<T>(
  source: Parameters<typeof pdfjs.getDocument>[0],
  operation: (document: PdfDocument) => Promise<T>,
  options: PdfDocumentLifecycleOptions = {},
): Promise<T> {
  ensurePdfjsWorker()
  const loadingTask = pdfjs.getDocument(source)
  let document: PdfDocument | null = null
  let cleanupPromise: Promise<void> | null = null
  let rejectAbort: ((reason: DOMException) => void) | null = null

  const cleanup = (): Promise<void> => {
    if (!cleanupPromise) {
      cleanupPromise = Promise.resolve(document ? document.destroy() : loadingTask.destroy())
        .catch((error: unknown) => {
          logger.warn("[pdfjs] document teardown failed", {
            error: error instanceof Error ? error.message : String(error),
          })
        })
    }
    return cleanupPromise
  }

  const abortPromise = new Promise<never>((_, reject) => {
    rejectAbort = reject
  })
  const handleAbort = () => {
    void cleanup()
    rejectAbort?.(abortError())
  }

  options.signal?.addEventListener("abort", handleAbort, { once: true })
  try {
    if (options.signal?.aborted) handleAbort()
    document = await Promise.race([loadingTask.promise, abortPromise])
    return await Promise.race([operation(document), abortPromise])
  } finally {
    options.signal?.removeEventListener("abort", handleAbort)
    rejectAbort = null
    await cleanup()
  }
}
