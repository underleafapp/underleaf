import type { AnyPluginConfig, Value } from "platejs"

import { deserializeHtml } from "@platejs/core"
import { PlateStatic } from "platejs/static"
import { createElement } from 'react'

import { isNodeRecord, nodeId, nodeType, uniqueNodeId } from "./node-utils"
import { createEditorCodecContext } from "./editor-codec-context"
import { canonicalizeForCodec } from "./document-ir"
import { DEFAULT_FONT_FAMILY, resolveFontFamily } from "./fonts"
import { applyVariablesToValue } from "./variables"
import { addHtmlNodeMetadata, readHtmlNodeMetadata } from "./html-node-metadata"

interface ClipboardMathMarker {
  token: string
  texExpression: string
  display: boolean
}

const CLIPBOARD_MATH_SELECTOR = [
  "math",
  "mjx-container",
  ".katex-display",
  ".katex",
  "[data-math]",
  "[data-latex]",
  "[data-tex]",
  "[data-formula]",
].join(",")

function stripMathDelimiters(value: string): string {
  const trimmed = value.trim()
  if (trimmed.startsWith("$$") && trimmed.endsWith("$$")) return trimmed.slice(2, -2).trim()
  if (trimmed.startsWith("\\[") && trimmed.endsWith("\\]")) return trimmed.slice(2, -2).trim()
  if (trimmed.startsWith("\\(") && trimmed.endsWith("\\)")) return trimmed.slice(2, -2).trim()
  return trimmed
}

function mathSource(element: Element): string {
  const annotation = Array.from(element.querySelectorAll("annotation")).find((candidate) => {
    const encoding = candidate.getAttribute("encoding")?.trim().toLowerCase()
    return encoding === "application/x-tex" || encoding === "application/tex" || encoding === "application/x-latex" || encoding === "application/latex" || encoding === "text/x-latex" || encoding === "text/tex"
  })
  const mathElement = element.matches("math") ? element : element.querySelector("math")
  const dataElement = element.matches("[data-latex], [data-tex], [data-math], [data-formula]")
    ? element
    : element.querySelector("[data-latex], [data-tex], [data-math], [data-formula]")
  const candidates = [
    annotation?.textContent,
    element.getAttribute("data-latex"),
    element.getAttribute("data-tex"),
    element.getAttribute("data-math"),
    element.getAttribute("data-formula"),
    dataElement?.getAttribute("data-latex"),
    dataElement?.getAttribute("data-tex"),
    dataElement?.getAttribute("data-math"),
    dataElement?.getAttribute("data-formula"),
    mathElement?.getAttribute("alttext"),
    mathElement?.getAttribute("aria-label"),
  ]
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) return stripMathDelimiters(candidate)
  }
  return ""
}

function mathContainer(element: Element): Element {
  if (element.matches(".katex-display, .katex, mjx-container")) return element
  return element.closest(".katex-display, .katex, mjx-container") ?? element
}

function isDisplayMath(element: Element): boolean {
  const math = element.matches("math") ? element : element.querySelector("math")
  const className = typeof element.className === "string" ? element.className : ""
  return (
    element.matches(".katex-display, [data-display=\"block\"], [data-display=\"true\"]") ||
    /(?:math[-_ ]?(?:display|block)|display[-_ ]?math)/i.test(className) ||
    element.getAttribute("display") === "block" ||
    element.getAttribute("display") === "true" ||
    math?.getAttribute("display") === "block" ||
    math?.getAttribute("display") === "true"
  )
}

function prepareClipboardMathHtml(html: string): { html: string; markers: Map<string, ClipboardMathMarker> } | null {
  if (!html.trim() || typeof DOMParser !== "function") return null

  let parsed: Document
  try {
    parsed = new DOMParser().parseFromString(html, "text/html")
  } catch {
    return null
  }

  const markers = new Map<string, ClipboardMathMarker>()
  const selectedContainers: Element[] = []
  for (const candidate of Array.from(parsed.body.querySelectorAll(CLIPBOARD_MATH_SELECTOR))) {
    const container = mathContainer(candidate)
    if (selectedContainers.some((selected) => selected === container || selected.contains(container))) continue
    const texExpression = mathSource(container)
    if (!texExpression) continue
    selectedContainers.push(container)

    const token = `UNDERLEAFCLIPBOARDEQUATION${markers.size}`
    markers.set(token, { token, texExpression, display: isDisplayMath(container) })
    const placeholder = parsed.createElement("span")
    placeholder.setAttribute("data-underleaf-clipboard-math", token)
    placeholder.textContent = token
    container.replaceWith(placeholder)
  }

  return markers.size > 0 ? { html: parsed.body.innerHTML, markers } : null
}

function makeFreshId(usedIds: Set<string>): string {
  return uniqueNodeId(usedIds)
}

function restoreClipboardMath(value: Value, markers: Map<string, ClipboardMathMarker>): Value {
  const markerPattern = new RegExp([...markers.keys()].map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g")

  const equationFor = (marker: ClipboardMathMarker): Record<string, unknown> => ({
    type: marker.display ? "equation" : "inline_equation",
    texExpression: marker.texExpression,
    children: [{ text: "" }],
  })

  const restoreLeaf = (leaf: Record<string, unknown>): unknown[] => {
    if (typeof leaf.text !== "string" || !markerPattern.test(leaf.text)) return [leaf]
    markerPattern.lastIndex = 0
    const restored: unknown[] = []
    let cursor = 0
    for (const match of leaf.text.matchAll(markerPattern)) {
      const index = match.index ?? 0
      if (index > cursor) restored.push({ ...leaf, text: leaf.text.slice(cursor, index) })
      const marker = markers.get(match[0])
      if (marker) restored.push(equationFor(marker))
      cursor = index + match[0].length
    }
    if (cursor < leaf.text.length) restored.push({ ...leaf, text: leaf.text.slice(cursor) })
    return restored.length > 0 ? restored : [leaf]
  }

  const demoteBlockEquations = (children: unknown[]): unknown[] => children.map((child) => {
    if (!isNodeRecord(child)) return child
    return nodeType(child) === "equation" ? { ...child, type: "inline_equation" } : child
  })

  const restore = (node: unknown): unknown => {
    if (Array.isArray(node)) {
      return node.flatMap((child) => {
        const restored = restore(child)
        return Array.isArray(restored) ? restored : [restored]
      })
    }
    if (!isNodeRecord(node)) return node
    const record = node
    if (typeof record.text === "string") return restoreLeaf(record)
    if (!Array.isArray(record.children)) return record

    let children = restore(record.children) as unknown[]
    if (nodeType(record) === "p") {
      const meaningfulChildren = children.filter((child) => {
        return !isNodeRecord(child) || typeof child.text !== "string" || child.text.trim() !== ""
      })
      const onlyChild = meaningfulChildren.length === 1 ? meaningfulChildren[0] : undefined
      if (isNodeRecord(onlyChild) && nodeType(onlyChild) === "equation") {
        const id = nodeId(record)
        return { ...onlyChild, ...(id ? { id } : {}) }
      }
    }
    // A display equation embedded beside prose cannot be a block child of a
    // paragraph, link, table cell, or other inline container. Keep the source
    // as a correctly typed inline equation in those mixed contexts.
    if (nodeType(record) === "p" || nodeType(record) === "a") children = demoteBlockEquations(children)
    return { ...record, children }
  }

  return restore(value) as Value
}

function freshenElementIds(value: Value, existingIds: Iterable<string>): Value {
  const usedIds = new Set(existingIds)
  const visit = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(visit)
    if (!isNodeRecord(node)) return node
    if (!nodeType(node) || !Array.isArray(node.children)) return node
    const children = node.children.map(visit)
    const id = makeFreshId(usedIds)
    usedIds.add(id)
    return { ...node, id, children }
  }
  return visit(value) as Value
}

function createHtmlEditor(value: Value | undefined, plugins: readonly AnyPluginConfig[]) {
  return createEditorCodecContext(value, plugins).editor
}

export interface PlateToHtmlOptions {
  variables?: Array<{ key: string; value: string }>
  includeNodeMetadata?: boolean
}

/** Plate value → HTML via the static renderer for the kit's plugins.
 * Slate-internal attributes are stripped (including highlighter metadata);
 * `data-block-id` is kept so exported HTML preserves Underleaf node identity. */
export async function plateToHtml(value: Value, options: PlateToHtmlOptions | undefined, plugins: readonly AnyPluginConfig[]): Promise<string> {
  const transformedValue = options?.variables ? applyVariablesToValue(value, options.variables) : value
  const canonical = ensureContentIds(canonicalizeForCodec(transformedValue))
  const resolveFonts = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(resolveFonts)
    if (!isNodeRecord(node)) return node
    // Digits in family names (for example Source Serif 4) require CSS quotes.
    const family = typeof node.fontFamily === 'string' ? resolveFontFamily(node.fontFamily) : undefined
    return { ...node, ...(family ? { fontFamily: `"${family}"` } : {}), ...(Array.isArray(node.children) ? { children: node.children.map(resolveFonts) } : {}) }
  }
  const editor = createHtmlEditor(resolveFonts(canonical) as Value, plugins)
  // Plate's serializer globally decodes React's escaped markup. That turns
  // literal source into HTML and breaks quoted attributes before stripping.
  const { renderStaticHtml } = await import('./react-server')
  const html = renderStaticHtml(createElement(PlateStatic, { editor }))
  const markup = html.replace(/ class="([^"]*)"/g, (_, value: string) => {
    const classes = value.split(/\s+/).filter(name => /^(?:slate-|hljs-)/.test(name))
    return classes.length ? ` class="${classes.join(' ')}"` : ''
  }).replace(/<([a-z][\w-]*)([^>]*\sdata-block-id="([^"]*)"[^>]*)>/gi, (tag, name, attrs, id) => /\sid=/.test(attrs) ? tag : `<${name} id="block-${id}"${attrs}>`).replace(/ data-(?:slate-[a-z-]+|testid)="[^"]*"/g, '')
  return options?.includeNodeMetadata === false ? markup : addHtmlNodeMetadata(markup, canonical)
}

import { ensureContentIds } from "@underleaf/document-core/identity"

export interface PlateToHtmlDocumentOptions {
  title?: string
  fontFamily?: string
  fontCss?: string
}

function escapeHtmlText(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]!)
}

/** Wraps a body HTML fragment into a complete standalone HTML document with typography & styling. */
export function wrapHtmlDocument(bodyHtml: string, options: PlateToHtmlDocumentOptions = {}): string {
  const title = options.title || "Document"
  // Persisted font values are untrusted document data. Only emit a family
  // from the bundled catalog; never interpolate arbitrary CSS into <style>.
  const font = resolveFontFamily(options.fontFamily) ?? DEFAULT_FONT_FAMILY
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: https: http:; media-src data: https: http:; base-uri 'none'; form-action 'none'">
  <meta name="referrer" content="no-referrer">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtmlText(title)}</title>
  <style>
    ${options.fontCss ?? ""}
    body {
      font-family: "${escapeHtmlText(font)}";
      line-height: 1.6;
      color: #1e293b;
      max-width: 800px;
      margin: 2rem auto;
      padding: 0 1.5rem;
    }
    h1, h2, h3, h4, h5, h6 { color: #0f172a; margin-top: 1.5em; margin-bottom: 0.5em; font-weight: 600; }
    p { margin: 0.75em 0; }
    .slate-p, h1, h2, h3, h4, h5, h6 { white-space: pre-wrap; }
    .slate-video video, .slate-audio audio, .slate-media_embed iframe { width: 100%; max-width: 100%; }
    blockquote { border-left: 3px solid #3b82f6; padding-left: 1rem; margin: 1rem 0; color: #475569; background: #f8fafc; padding: 0.75rem 1rem; border-radius: 0 4px 4px 0; }
    code { font-family: ui-monospace, monospace; background: #f1f5f9; padding: 0.2em 0.4em; border-radius: 4px; font-size: 0.9em; }
    pre code { background: none; padding: 0; }
    pre { background: #0f172a; color: #f8fafc; padding: 1rem; border-radius: 6px; overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; margin: 1rem 0; }
    th, td { border: 1px solid #e2e8f0; padding: 0.5rem 0.75rem; text-align: left; }
    th { background: #f8fafc; font-weight: 600; }
    img { max-width: 100%; height: auto; border-radius: 4px; }
    svg { max-width: 100%; height: auto; }
    figcaption { white-space: pre-wrap; }
    .hljs-keyword, .hljs-selector-tag, .hljs-built_in { color: #c792ea; }
    .hljs-string, .hljs-attr { color: #c3e88d; }
    .hljs-number, .hljs-literal { color: #f78c6c; }
    .hljs-comment { color: #90a4ae; }
    .hljs-title, .hljs-function { color: #82aaff; }
    hr { border: none; border-top: 1px solid #e2e8f0; margin: 2rem 0; }
    a { color: #2563eb; text-decoration: underline; }
  </style>
</head>
<body>
${bodyHtml}
</body>
</html>`
}

/** HTML → Plate value, deserialized against the kit's plugin configuration. */
export function htmlToPlateValue(html: string, plugins: readonly AnyPluginConfig[]): Value {
  const restored = readHtmlNodeMetadata(html, plugins)
  if (restored) return restored
  const editor = createHtmlEditor(undefined, plugins)
  // Static blocks inside a list item must become its inline content rather
  // than a second paragraph nested inside Plate's paragraph list node.
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  for (const block of parsed.body.querySelectorAll('.slate-p')) {
    const list = block.firstElementChild
    if (block.childNodes.length === 1 && list?.matches('ul, ol')) block.replaceWith(list)
  }
  for (const item of parsed.body.querySelectorAll('li')) {
    if (item.dataset.listStyleType === 'todo') {
      item.querySelector(':scope > [role="img"]')?.remove()
      const taskBody = item.querySelector(':scope > div')
      if (taskBody) taskBody.replaceWith(...taskBody.childNodes)
    }
    for (const block of item.querySelectorAll(':scope > p, :scope > .slate-p')) {
      if (block instanceof HTMLElement && !item.style.cssText) item.style.cssText = block.style.cssText
      block.replaceWith(...block.childNodes)
    }
  }
  const val = deserializeHtml(editor, { element: parsed.body.innerHTML }) as unknown as Value
  return ensureContentIds(canonicalizeForCodec(val))
}

/**
 * HTML clipboard → collision-free Plate fragment for pasted ChatGPT-style
 * math. KaTeX/MathJax clipboard HTML contains both visible glyphs and a TeX
 * annotation; the normal HTML deserializer preserves both as text. Replace
 * those math containers with safe markers before deserializing, then restore
 * them as native equation nodes so the editor and PDF use the same source.
 * Returns null when the HTML has no recoverable TeX annotation.
 */
export function htmlToPlateClipboardValue(html: string, existingIds: Iterable<string>, plugins: readonly AnyPluginConfig[]): Value | null {
  const restored = readHtmlNodeMetadata(html, plugins)
  if (restored) return freshenElementIds(restored, existingIds)
  const prepared = prepareClipboardMathHtml(html)
  if (!prepared) return null
  try {
    const parsed = htmlToPlateValue(prepared.html, plugins)
    return freshenElementIds(restoreClipboardMath(parsed, prepared.markers), existingIds)
  } catch {
    return null
  }
}


export interface HtmlCodecRuntime {
  plugins: readonly AnyPluginConfig[]
}

/** Create the canonical HTML codec with an explicit static plugin runtime. */
export function createHtmlCodec(runtime: HtmlCodecRuntime) {
  const plugins = runtime.plugins
  return Object.freeze({
    plateToHtml: (value: Value, options?: PlateToHtmlOptions) => plateToHtml(value, options, plugins),
    htmlToPlateValue: (html: string) => htmlToPlateValue(html, plugins),
    htmlToPlateClipboardValue: (html: string, existingIds: Iterable<string>) => htmlToPlateClipboardValue(html, existingIds, plugins),
    wrapHtmlDocument,
  })
}
