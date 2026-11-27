import { createDownloadPort } from "@/lib/browser-ports"

export function downloadBlob(blob: Blob, filename: string): void {
  createDownloadPort().downloadBlob(blob, filename)
}
