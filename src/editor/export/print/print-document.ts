import type { Value } from "platejs"
import type { PublishingSettings, VariableDefinition } from "@underleaf/document-core/schema"
import { desktopApp } from "@/lib/desktop-app"
import { downloadBlob } from "@/lib/file-download"
import { exportStem } from "@/editor/export/export-job"
import { typstEngine } from "@/features/typst/typst-engine"

/**
 * PDFs from the editor. Typst lays the document out, the same engine and the
 * same layout as the page view and `underleaf render`: in the Tauri app its
 * native engine (with a Save panel), in a browser the editor's own WebAssembly
 * engine, and the file is downloaded.
 */

export interface PrintOptions {
  title: string
  publishing?: Partial<PublishingSettings>
  variables?: readonly VariableDefinition[]
  /** How much to shrink the images in the PDF: 0 keeps them as they are (the desktop app only). */
  compression?: number
}

function engineDocument(value: Value, options: PrintOptions) {
  return { title: options.title, content: value, publishing: options.publishing ?? {}, variables: options.variables ?? [] }
}

/** Saves the document as a PDF; false when the person cancelled the Save panel. */
export async function savePdf(value: Value, options: PrintOptions, signal?: AbortSignal): Promise<boolean> {
  const app = desktopApp()
  if (app?.printDocument) {
    const { buildTypstPrintRequest } = await import("./typst-request")
    return app.printDocument({ ...(await buildTypstPrintRequest(value, options, signal)), compression: options.compression ?? 0 })
  }
  const { bytes } = await typstEngine().pdf(engineDocument(value, options))
  if (signal?.aborted) throw new DOMException("Export aborted", "AbortError")
  downloadBlob(new Blob([bytes as BlobPart], { type: "application/pdf" }), `${exportStem(options.title)}.pdf`)
  return true
}

/** The first page as an image, for the export dialog's thumbnail. Revoke the URL when done. */
export async function previewFirstPage(value: Value, options: PrintOptions, signal?: AbortSignal): Promise<{ url: string; pageCount: number }> {
  const { bytes, pageCount } = await typstEngine().pagePng(engineDocument(value, options), 1, 48)
  if (signal?.aborted) throw new DOMException("Preview aborted", "AbortError")
  return { url: URL.createObjectURL(new Blob([bytes as BlobPart], { type: "image/png" })), pageCount }
}

/** What the PDF weighs at each compression level, lightest first; null where the app cannot say (a browser). */
export async function pdfSizes(value: Value, options: PrintOptions, signal?: AbortSignal): Promise<number[] | null> {
  const app = desktopApp()
  if (!app?.pdfSizes) return null
  const { buildTypstPrintRequest } = await import("./typst-request")
  const request = await buildTypstPrintRequest(value, options, signal)
  const sizes = await app.pdfSizes(request)
  if (signal?.aborted) throw new DOMException("Estimate aborted", "AbortError")
  return sizes
}
