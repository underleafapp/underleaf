import type { Value } from "platejs"
import { DEFAULT_FONT_FAMILY, FONT_CATALOG, resolveFontFamily } from "@underleaf/document-export/fonts"
import { themeFontFamilies } from "@underleaf/document-core/theme"
import { renderPrintHtml, type PrintHtml } from "@underleaf/document-export/print"
import type { PublishingSettings, VariableDefinition } from "@underleaf/document-core/schema"
import { stripTransientEditorNodes } from "@/editor/document/document-persistence-utils"
import type { RenderDiagnostic } from "@/lib/compile-errors"
import { resolvePlateMedia } from "@/editor/export/media/media"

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
}

const LATIN_MODERN = {
  regular: "/fonts/lmroman10-regular.otf",
  bold: "/fonts/lmroman10-bold.otf",
  italic: "/fonts/lmroman10-italic.otf",
  boldItalic: "/fonts/lmroman10-bolditalic.otf",
}

function fontFamiliesIn(value: unknown, families: Set<string>): void {
  const stack: unknown[] = [value]
  while (stack.length > 0) {
    const node = stack.pop()
    if (Array.isArray(node)) { stack.push(...node); continue }
    if (!node || typeof node !== "object") continue
    const record = node as Record<string, unknown>
    if (typeof record.fontFamily === "string") families.add(resolveFontFamily(record.fontFamily) ?? DEFAULT_FONT_FAMILY)
    if (Array.isArray(record.children)) stack.push(record.children)
  }
}

/** `@font-face` rules pointing at the bundled files, for the families the document uses. */
export function printFontCss(value: unknown, publishing?: Partial<PublishingSettings>, origin = typeof location === "undefined" ? "" : location.origin): string {
  // Absolute URLs: Paged.js resolves stylesheet URLs against the frame's about:srcdoc address.
  const families = new Set([...themeFontFamilies(publishing), "JetBrains Mono"])
  fontFamiliesIn(value, families)
  const rules = [`@import url("${origin}/fonts/katex/katex.min.css");`, `@font-face{font-family:"Latin Modern Math";src:url("${origin}/fonts/latinmodern-math.otf")}`]
  for (const family of families) {
    const files = FONT_CATALOG.find((item) => item.family === family)?.files ?? (family === DEFAULT_FONT_FAMILY ? LATIN_MODERN : undefined)
    if (!files) continue
    for (const [face, path] of Object.entries(files)) {
      if (typeof path !== "string") continue
      const weight = face === "bold" || face === "boldItalic" ? 700 : 400
      const style = face === "italic" || face === "boldItalic" ? "italic" : "normal"
      rules.push(`@font-face{font-family:"${family}";font-weight:${weight};font-style:${style};src:url("${origin}${path}")}`)
    }
  }
  return rules.join("\n")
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

/** Added to the frame after Paged.js runs (it drops @media screen rules from the stylesheets it processes). */
export const PAGED_DESK_CSS = `
html { background: #eeeef0 !important; }
body { margin: 0; padding: 14px 0; }
.pagedjs_pages { display: flex; flex-direction: column; align-items: center; gap: 14px; }
.pagedjs_page { background: var(--ul-bg, #fff); box-shadow: 0 1px 3px rgba(0,0,0,.12), 0 0 0 1px rgba(0,0,0,.04); }
[data-block-id] { cursor: pointer; }
`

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
  const print = await renderPrintHtml(
    { title: options.title, content: withMedia(content, urls) as unknown[], publishing, variables: [...(options.variables ?? [])] },
    { fontCss: printFontCss(content, publishing), extraCss: screenSheetCss(widthMm, marginMm) },
  )
  return { ...print, diagnostics: assetManifest.diagnostics, sheetWidthPx: (widthMm * 96) / 25.4 }
}

/**
 * Open the browser's print dialog for the document; "Save as PDF" there makes
 * the same PDF as `underleaf render` (both are Chromium printing this HTML).
 */
export async function printDocument(value: Value, options: PrintViewOptions, signal?: AbortSignal): Promise<void> {
  const view = await buildPrintView(value, options, signal)
  const frame = document.createElement("iframe")
  frame.setAttribute("sandbox", "allow-same-origin allow-modals")
  frame.setAttribute("aria-hidden", "true")
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden"
  frame.srcdoc = view.html
  document.body.append(frame)
  try {
    await new Promise<void>((resolve) => frame.addEventListener("load", () => resolve(), { once: true }))
    await frame.contentDocument?.fonts.ready
    if (signal?.aborted) throw new DOMException("Print aborted", "AbortError")
    frame.contentWindow?.print()
  } finally {
    // print() blocks until the dialog closes in Chromium; elsewhere give it time to read the frame.
    window.setTimeout(() => frame.remove(), 60_000)
  }
}
