import { desktopApp } from "@/lib/desktop-app"

/** Downloads `blob`; in the app, through the system's Save panel. False when the person cancels it. */
export async function saveDownload(blob: Blob, filename: string): Promise<boolean> {
  const save = desktopApp()?.saveFile
  if (save) return save(filename, await blob.arrayBuffer())
  downloadBlob(blob, filename)
  return true
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = filename
  anchor.click()
  globalThis.setTimeout(() => URL.revokeObjectURL(url), 0)
}
