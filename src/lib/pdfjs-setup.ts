import { pdfjs } from "react-pdf"
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url"

let initialized = false

export function ensurePdfjsWorker(): void {
  if (initialized) return
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  initialized = true
}
