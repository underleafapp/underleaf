import type { AnyPluginConfig, Value } from "platejs"
import { deserializeHtml } from "@platejs/core"
import { CONTENT_SCHEMA, findTreeBoundsIssue } from "@underleaf/document-core/schema"
import { ensureContentIds } from "@underleaf/document-core/identity"
import { isNodeRecord } from "./node-utils"
import { createEditorCodecContext } from "./editor-codec-context"

const ATTRIBUTE = 'data-underleaf-node'

/** Properties exclude children, so partial selections never copy hidden text. */
export function addHtmlNodeMetadata(html: string, value: Value): string {
  const metadata = new Map<string, string>()
  const visit = (node: unknown) => {
    if (!isNodeRecord(node) || !Array.isArray(node.children)) return
    const { children, ...properties } = node
    if (typeof node.id === 'string') metadata.set(node.id, encodeURIComponent(JSON.stringify(properties)))
    children.forEach(visit)
  }
  value.forEach(visit)
  return html.replace(/data-block-id="([^"]+)"/g, (attribute, id: string) => {
    const encoded = metadata.get(id)
    return encoded ? `${attribute} ${ATTRIBUTE}="${encoded}"` : attribute
  })
}

const VOID_TYPES = new Set(['img', 'video', 'audio', 'file', 'media_embed', 'date', 'equation', 'inline_equation', 'barchart', 'plot', 'drawing', 'mermaid', 'hr', 'pagebreak', 'placeholder', 'toc', 'footnoteReference', 'ref', 'cite', 'bibliography', 'entry'])
const INLINE_CONTAINERS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'a', 'toggle', 'code_line'])

/** Restore properties around selected HTML, then validate the untrusted V2 tree. */
export function readHtmlNodeMetadata(html: string, plugins: readonly AnyPluginConfig[]): Value | null {
  if (!html.includes(ATTRIBUTE) || html.length > 8_000_000 || typeof DOMParser !== 'function') return null
  const document = new DOMParser().parseFromString(html, 'text/html')
  const elements = Array.from(document.body.querySelectorAll('*'))
  if (elements.length > 50_000 || elements.some(element => {
    let depth = 0
    for (let parent = element.parentElement; parent; parent = parent.parentElement) if (++depth > 100) return true
    return false
  })) return null
  const editor = createEditorCodecContext(undefined, plugins).editor
  let tokenIndex = 0
  const markers = new Map<string, Record<string, unknown>>()
  const tokenFor = (node: Record<string, unknown>) => {
    let token = `UNDERLEAFHTMLNODE${tokenIndex++}END`
    while (html.includes(token)) token = `UNDERLEAFHTMLNODE${tokenIndex++}END`
    markers.set(token, node)
    return token
  }
  const restore = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.flatMap(child => {
      const result = restore(child)
      return Array.isArray(result) ? result : [result]
    })
    if (!isNodeRecord(node)) return node
    if (typeof node.text === 'string') {
      const parts: unknown[] = []
      let start = 0
      for (const match of node.text.matchAll(/UNDERLEAFHTMLNODE\d+END/g)) {
        const replacement = markers.get(match[0])
        if (!replacement) continue
        if (match.index! > start) parts.push({ ...node, text: node.text.slice(start, match.index) })
        parts.push(replacement)
        start = match.index! + match[0].length
      }
      if (!parts.length) return node
      if (start < node.text.length) parts.push({ ...node, text: node.text.slice(start) })
      return parts
    }
    const children = restore(node.children) as unknown[]
    if (node.type === 'p' && children?.length === 1 && isNodeRecord(children[0]) && typeof children[0].type === 'string') return children[0]
    return { ...node, children }
  }
  const decode = (element: Element): Record<string, unknown> | null => {
    try {
      const encoded = element.getAttribute(ATTRIBUTE) ?? ''
      if (encoded.length > 8_000_000) return null
      const properties: unknown = JSON.parse(decodeURIComponent(encoded))
      if (!isNodeRecord(properties) || typeof properties.type !== 'string') return null
      const { children: _children, ...metadata } = properties
      if (VOID_TYPES.has(properties.type)) return { ...metadata, children: [{ text: '' }] }
      if (properties.type === 'code_block') {
        const code = element.querySelector('pre code')
        const lines = code ? Array.from(code.querySelectorAll('.slate-code_line')).map(line => line.textContent?.replace(/\uFEFF/g, '') ?? '') : []
        return { ...metadata, children: (lines.length ? lines : (code?.textContent ?? '').split('\n')).map(text => ({ type: 'code_line', children: [{ text }] })) }
      }
      const clone = element.cloneNode(true) as Element
      clone.querySelectorAll('[data-underleaf-ui], [style*="color:transparent"]').forEach(node => node.remove())
      const nested = Array.from(clone.querySelectorAll(`[${ATTRIBUTE}]`)).filter(node => node.parentElement?.closest(`[${ATTRIBUTE}]`) === clone)
      if (!INLINE_CONTAINERS.has(properties.type) && nested.length) return { ...metadata, children: nested.map(decode).filter(Boolean) }
      for (const child of nested) {
        const decoded = decode(child)
        if (!decoded) { child.removeAttribute(ATTRIBUTE); continue }
        const span = document.createElement('span')
        span.textContent = tokenFor(decoded)
        child.replaceWith(span)
      }
      let source = clone.innerHTML
      if (properties.type === 'p' && properties.listStyleType) source = clone.querySelector('li')?.innerHTML ?? source
      const parsed = restore(deserializeHtml(editor, { element: source, collapseWhiteSpace: false })) as Value
      const children = INLINE_CONTAINERS.has(properties.type) ? parsed.flatMap(node => node.type === 'p' ? node.children : [node]) : parsed
      return { ...metadata, children: children.length ? children : [{ text: '' }] }
    } catch { return null }
  }
  for (const element of Array.from(document.body.querySelectorAll(`[${ATTRIBUTE}]`))) {
    if (!element.isConnected || element.parentElement?.closest(`[${ATTRIBUTE}]`)) continue
    const decoded = decode(element)
    if (!decoded) continue
    const paragraph = document.createElement('p')
    paragraph.textContent = tokenFor(decoded)
    element.replaceWith(paragraph)
  }
  if (!markers.size) return null
  const restored = restore(deserializeHtml(editor, { element: document.body.innerHTML }))
  if (findTreeBoundsIssue(restored)) return null
  const validated = CONTENT_SCHEMA.safeParse(ensureContentIds(restored as Value))
  return validated.success ? validated.data as Value : null
}
