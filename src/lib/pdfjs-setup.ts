import { pdfjs } from "react-pdf"
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url"
import { logger } from "@/lib/client-logger"

const CDN_WORKER =
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.296/build/pdf.worker.min.mjs"

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl || CDN_WORKER

if (!workerUrl) {
  logger.warn("PDF worker Vite URL was empty, falling back to CDN")
}
