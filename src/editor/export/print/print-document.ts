import type { Value } from "platejs"
import type { PublishingSettings, VariableDefinition } from "@underleaf/document-core/schema"
import { desktopApp, type RenderedPdf } from "@/lib/desktop-app"
import { stripTransientEditorNodes } from "@/editor/document/document-persistence-utils"
import { useDocumentStore } from "@/editor/document/store"
import { desktopPaths } from "@/features/desktop-editor/desktop-session"

/**
 * PDFs from the editor: the app opens the document read-only in a hidden
 * window in print mode and Chromium prints those same pages
 * (apps/desktop/src/print.ts), so the PDF is the page view.
 */

export interface PrintOptions {
  title: string
  publishing?: Partial<PublishingSettings>
  variables?: readonly VariableDefinition[]
}

function printRequest(value: Value, options: PrintOptions, documentPath: string) {
  return {
    title: options.title,
    document: {
      title: options.title,
      content: stripTransientEditorNodes(value) as unknown[],
      publishing: options.publishing ?? {},
      variables: [...(options.variables ?? [])],
    },
    documentPath,
  }
}

/** The open document's file, in the app. */
function openPath(): string | undefined {
  const docId = useDocumentStore.getState().id
  return docId ? desktopPaths.get(docId) : undefined
}

/** Opens the system's print dialog with the document as it is in the editor now; false when cancelled. */
export async function printDocument(value: Value): Promise<boolean> {
  const pdf = desktopApp()?.pdf
  const documentPath = openPath()
  if (!pdf?.print || !documentPath) throw new Error("Printing is done by the Underleaf app.")
  const { title, publishing, variables } = useDocumentStore.getState()
  return pdf.print(printRequest(value, { title: title || "Untitled document", publishing, variables }, documentPath))
}

/** Prints the document as it is in the editor now; the PDF waits in the app for `savePdf`. */
export async function renderPdf(value: Value, options: PrintOptions, signal?: AbortSignal): Promise<RenderedPdf> {
  const app = desktopApp()
  const documentPath = openPath()
  if (!app?.pdf || !documentPath) throw new Error("PDFs are made by the Underleaf app.")
  const rendered = await app.pdf.render({ ...printRequest(value, options, documentPath), keepPages: true })
  if (signal?.aborted) forgetPdf(rendered.token)
  if (signal?.aborted) throw new DOMException("Export aborted", "AbortError")
  return rendered
}

/** A picture of one page of a rendered PDF, or undefined where only the first page has one (a page served to a browser). */
export async function pdfPage(token: string, page: number): Promise<string | undefined> {
  return desktopApp()?.pdf?.page?.(token, page)
}

/** Lets the app drop a PDF nobody will save. */
export function forgetPdf(token: string): void {
  void desktopApp()?.pdf?.forget?.(token).catch(() => undefined)
}

/** Saves a rendered PDF with a Save panel; false when the person cancelled. */
export async function savePdf(token: string): Promise<boolean> {
  const app = desktopApp()
  if (!app?.pdf) throw new Error("PDFs are made by the Underleaf app.")
  return app.pdf.save(token)
}
