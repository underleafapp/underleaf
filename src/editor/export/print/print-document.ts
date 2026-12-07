import type { Value } from "platejs"
import type { PublishingSettings, VariableDefinition } from "@underleaf/document-core/schema"
import { desktopApp } from "@/lib/desktop-app"
import { downloadBlob } from "@/lib/file-download"
import { stripTransientEditorNodes } from "@/editor/document/document-persistence-utils"
import { useDocumentStore } from "@/editor/document/store"
import { exportStem } from "@/editor/export/export-job"
import { desktopPaths } from "@/features/desktop-editor/desktop-session"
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

function hasBrowserOnlyImage(value: Value): boolean {
  const stack: unknown[] = Array.isArray(value) ? [...value] : []
  while (stack.length > 0) {
    const node = stack.pop()
    if (!node || typeof node !== "object") continue
    const rec = node as Record<string, unknown>
    if (rec.type === "img") {
      const url = typeof rec.url === "string" ? rec.url : typeof rec.imageUrl === "string" ? rec.imageUrl : ""
      if (url.startsWith("blob:") || url.startsWith("/api/")) return true
    }
    if (Array.isArray(rec.children)) stack.push(...rec.children)
  }
  return false
}

async function resolveDesktopOrFallbackRequest(value: Value, options: PrintOptions, signal?: AbortSignal) {
  const docId = useDocumentStore.getState().id
  const documentPath = docId ? desktopPaths.get(docId) : undefined
  if (documentPath && !hasBrowserOnlyImage(value)) {
    return {
      title: options.title,
      document: {
        title: options.title,
        content: stripTransientEditorNodes(value) as unknown[],
        publishing: options.publishing ?? {},
        variables: [...(options.variables ?? [])],
      },
      figures: {},
      documentPath,
    }
  }
  const { buildTypstPrintRequest } = await import("./typst-request")
  const request = await buildTypstPrintRequest(value, options, signal)
  return documentPath ? { ...request, documentPath } : request
}

/** Saves the document as a PDF; false when the person cancelled the Save panel. */
export async function savePdf(value: Value, options: PrintOptions, signal?: AbortSignal): Promise<boolean> {
  const app = desktopApp()
  if (app?.printDocument) {
    const request = await resolveDesktopOrFallbackRequest(value, options, signal)
    return app.printDocument({ ...request, compression: options.compression ?? 0 })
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
  const request = await resolveDesktopOrFallbackRequest(value, options, signal)
  const sizes = await app.pdfSizes(request)
  if (signal?.aborted) throw new DOMException("Estimate aborted", "AbortError")
  return sizes
}
