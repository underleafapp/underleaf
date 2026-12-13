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

/** Prints the document as it is in the editor now; the PDF waits in the app for `savePdf`. */
export async function renderPdf(value: Value, options: PrintOptions, signal?: AbortSignal): Promise<RenderedPdf> {
  const app = desktopApp()
  const docId = useDocumentStore.getState().id
  const documentPath = docId ? desktopPaths.get(docId) : undefined
  if (!app?.pdf || !documentPath) throw new Error("PDFs are made by the Underleaf app.")
  const rendered = await app.pdf.render({
    title: options.title,
    document: {
      title: options.title,
      content: stripTransientEditorNodes(value) as unknown[],
      publishing: options.publishing ?? {},
      variables: [...(options.variables ?? [])],
    },
    documentPath,
  })
  if (signal?.aborted) throw new DOMException("Export aborted", "AbortError")
  return rendered
}

/** Saves a rendered PDF with a Save panel; false when the person cancelled. */
export async function savePdf(token: string): Promise<boolean> {
  const app = desktopApp()
  if (!app?.pdf) throw new Error("PDFs are made by the Underleaf app.")
  return app.pdf.save(token)
}
