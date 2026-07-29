import { pdfjs } from "react-pdf"

export function ensurePdfjsWorker(): void {
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs"
}
