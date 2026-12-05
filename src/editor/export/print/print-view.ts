import type { Value } from "platejs"
import { renderPrintHtml, type PrintHtml } from "@underleaf/document-export/print"
import type { PublishingSettings, VariableDefinition } from "@underleaf/document-core/schema"
import { stripTransientEditorNodes } from "@/editor/document/document-persistence-utils"
import type { RenderDiagnostic } from "@/lib/compile-errors"
import { resolvePlateMedia } from "@/editor/export/media/media"
import { printFontCss } from "./print-fonts"
import { desktopApp } from "@/lib/desktop-app"
import { paginateFrame, type PaginateResult } from "@underleaf/document-export/print/paginate-pass"
import { loadPagedBundle } from "./paged-bundle"

export { printFontCss }

/**
 * The editor's print view: the same print HTML the CLI hands to headless
 * Chromium, built in the browser. Media (images, Mermaid, drawings) is
 * resolved by the editor's media pipeline and inlined as data URLs; fonts
 * load from the app's own `/fonts` folder.
 */

export interface PrintViewOptions {
  title: string
  publishing?: Partial<PublishingSettings>
  variables?: readonly VariableDefinition[]
}

export interface PrintView extends PrintHtml {
  diagnostics: RenderDiagnostic[]
  /** Paper width in CSS pixels, for fitting the sheet to a pane. */
  sheetWidthPx: number
  /** The only script nonce the page lets run (Paged.js, injected by `paginatePrintFrame`). */
  nonce: string
}

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error("Could not read media"))
    reader.readAsDataURL(file)
  })
}

function withMedia(value: unknown, urls: ReadonlyMap<string, string>): unknown {
  if (Array.isArray(value)) return value.map((child) => withMedia(child, urls))
  if (!value || typeof value !== "object") return value
  const node = value as Record<string, unknown>
  const children = Array.isArray(node.children) ? node.children.map((child) => withMedia(child, urls)) : node.children
  const url = typeof node.id === "string" ? urls.get(node.id) : undefined
  if (url && node.type === "img") return { ...node, url, imageUrl: url, children }
  if (url && (node.type === "mermaid" || node.type === "drawing")) return { ...node, renderedMediaUrl: url, children }
  return Array.isArray(children) ? { ...node, children } : node
}

/**
 * Screen-only chrome: Paged.js pages as sheets on a gray desk, or, when the
 * paginator is unavailable, the whole document as one sheet. Printing ignores it.
 * (Paged.js splits selectors on commas, so no selector lists here.)
 */
export function screenSheetCss(widthMm: number, marginMm: number): string {
  return `
@media screen {
  html { background: #eeeef0; }
  body { margin: 0; padding: 14px; }
  body:not(:has(.pagedjs_pages)) { box-sizing: border-box; width: ${widthMm}mm; min-height: 100vh; margin: 14px auto; padding: ${marginMm}mm; background: var(--ul-bg, #fff); box-shadow: 0 1px 3px rgba(0,0,0,.12); }
  .pagedjs_pages { display: flex; flex-direction: column; align-items: center; gap: 14px; }
  .pagedjs_page { background: var(--ul-bg, #fff); box-shadow: 0 1px 3px rgba(0,0,0,.12), 0 0 0 1px rgba(0,0,0,.04); }
  [data-block-id] { cursor: pointer; }
}`
}

export async function buildPrintView(value: Value, options: PrintViewOptions, signal?: AbortSignal): Promise<PrintView> {
  const content = stripTransientEditorNodes(value) as Value
  const { assetManifest } = await resolvePlateMedia(content, options.publishing, signal)
  const urls = new Map<string, string>()
  await Promise.all(Array.from(assetManifest.byNodeId, async ([nodeId, asset]) => {
    urls.set(nodeId, await readAsDataUrl(asset.file))
  }))
  if (signal?.aborted) throw new DOMException("Preview aborted", "AbortError")
  const publishing = (options.publishing ?? {}) as PublishingSettings
  const { printPageGeometry } = await import("@underleaf/document-export/print/print-css")
  const { widthMm, marginMm } = printPageGeometry(publishing)
  const nonce = crypto.randomUUID().replace(/-/g, "")
  const print = await renderPrintHtml(
    { title: options.title, content: withMedia(content, urls) as unknown[], publishing, variables: [...(options.variables ?? [])] },
    { fontCss: printFontCss(content, publishing), extraCss: screenSheetCss(widthMm, marginMm), scriptNonce: nonce },
  )
  return { ...print, diagnostics: assetManifest.diagnostics, sheetWidthPx: (widthMm * 96) / 25.4, nonce }
}

/**
 * Sandbox for a frame that paginates print HTML: scripts run (Paged.js), but
 * the page's own policy lets only the nonce'd bundle run, never document content.
 */
export const PRINT_FRAME_SANDBOX = "allow-same-origin allow-scripts allow-modals"

/**
 * Lays the print HTML out in pages inside `frame` with Paged.js, as the CLI
 * does before it prints: footnotes go to the foot of their page and page
 * numbers (table of contents, "see page 4") are filled in. The frame must be
 * in the document and sandboxed with `PRINT_FRAME_SANDBOX`.
 */
export async function paginatePrintFrame(frame: HTMLIFrameElement, view: Pick<PrintView, "html" | "nonce">, signal?: AbortSignal): Promise<PaginateResult> {
  const bundle = await loadPagedBundle()
  if (signal?.aborted) throw new DOMException("Print aborted", "AbortError")
  return paginateFrame(frame, view.html, bundle, { nonce: view.nonce })
}

/**
 * Open the browser's print dialog for the document; "Save as PDF" there makes
 * the same PDF as `underleaf render` (both are Chromium printing this HTML).
 */
export async function printDocument(value: Value, options: PrintViewOptions, signal?: AbortSignal): Promise<void> {
  const app = desktopApp()
  // The Tauri app prints with its own Typst engine.
  if (app?.printDocument) {
    const { buildTypstPrintRequest } = await import("./typst-request")
    await app.printDocument(await buildTypstPrintRequest(value, options, signal))
    return
  }
  const view = await buildPrintView(value, options, signal)
  // The Electron app paginates this HTML and saves it as a PDF itself, with a Save panel.
  if (app?.print) {
    await app.print(view.html, options.title, await loadPagedBundle())
    return
  }
  const frame = document.createElement("iframe")
  frame.setAttribute("sandbox", PRINT_FRAME_SANDBOX)
  frame.setAttribute("aria-hidden", "true")
  // Off screen at the paper's width: Paged.js lays the pages out in it before printing.
  frame.style.cssText = `position:fixed;left:-20000px;top:0;width:${Math.ceil(view.sheetWidthPx) + 40}px;height:600px;border:0;visibility:hidden`
  document.body.append(frame)
  try {
    // Pagination waits for the fonts before it lays the pages out.
    await paginatePrintFrame(frame, view, signal)
    if (signal?.aborted) throw new DOMException("Print aborted", "AbortError")
    frame.contentWindow?.print()
  } finally {
    // print() blocks until the dialog closes in Chromium; elsewhere give it time to read the frame.
    window.setTimeout(() => frame.remove(), 60_000)
  }
}
