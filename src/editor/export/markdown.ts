import type { Value } from "platejs"

import { MarkdownPlugin } from "@platejs/markdown"
import { createStaticEditor } from "platejs/static"

import { StaticEditorKit } from "@/editor/static-editor-kit"
import { uploadWithRetry } from "@/lib/upload-service"
import { CONTENT_SCHEMA } from "@/editor/document/schema"
import { hasUnsafeMarkdownPasteSyntax, isClearlyStructuredMarkdown } from "@/editor/markdown-paste-heuristics"
import { DocumentNodeRegistry } from "@/editor/document/node-registry"
import { applyVariablesToValue } from "@/lib/templates/variables"

export { hasUnsafeMarkdownPasteSyntax, isClearlyStructuredMarkdown } from "@/editor/markdown-paste-heuristics"

function createMarkdownEditor(value?: Value) {
  return createStaticEditor({ plugins: StaticEditorKit, ...(value ? { value } : {}) })
}

const CUSTOM_MARKDOWN_TAG = new RegExp(
  `<(${[...DocumentNodeRegistry.map((node) => node.markdownTag), "underleaf-toggle", "underleaf-pagebreak"].join("|")}) data-underleaf="([A-Za-z0-9+/=]+)"\\s*/>`,
  "g",
)

function encodeJson(obj: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(obj))
  let binary = ""
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary)
}

function encodeCustomNode(node: Record<string, unknown>): string {
  const descriptor = DocumentNodeRegistry.find((entry) => entry.type === node.type)
  if (descriptor) {
    return `<${descriptor.markdownTag} data-underleaf="${encodeJson(node)}" />`
  }
  if (node.type === "toggle") {
    return `<underleaf-toggle data-underleaf="${encodeJson(node)}" />`
  }
  if (node.type === "pagebreak") {
    return `<underleaf-pagebreak data-underleaf="${encodeJson(node)}" />`
  }
  throw new Error(`Unsupported custom Markdown node: ${String(node.type)}`)
}

function decodeCustomNode(tag: string, encoded: string): Record<string, unknown> | null {
  try {
    const binary = atob(encoded)
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
    const parsed = JSON.parse(new TextDecoder().decode(bytes))
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null
    const node = parsed as Record<string, unknown>
    if (tag === "underleaf-toggle" && node.type === "toggle" && Array.isArray(node.children)) return node
    if (tag === "underleaf-pagebreak" && node.type === "pagebreak" && Array.isArray(node.children)) return node
    const descriptor = DocumentNodeRegistry.find((entry) => entry.markdownTag === tag)
    if (!descriptor || node.type !== descriptor.type || !Array.isArray(node.children)) return null
    const validated = descriptor.dataSchema.safeParse(node)
    if (!validated.success) return null
    return node
  } catch {
    return null
  }
}

function deserializeMarkdown(markdown: string): Value {
  const customMap = new Map<string, Record<string, unknown>>()
  CUSTOM_MARKDOWN_TAG.lastIndex = 0
  let tokenIndex = 0
  const cleanMarkdown = markdown.replace(CUSTOM_MARKDOWN_TAG, (_match, tag, payload) => {
    const node = decodeCustomNode(tag, payload)
    if (!node) return ""
    const token = `UNDERLEAFCUSTOMTOKEN${tokenIndex++}${crypto.randomUUID().replaceAll("-", "")}`
    customMap.set(token, node)
    return token
  })

  const editor = createMarkdownEditor()
  const rawNodes = editor.getApi(MarkdownPlugin).markdown.deserialize(cleanMarkdown)
  if (customMap.size === 0) return rawNodes

  const restore = (node: unknown): unknown => {
    if (!node || typeof node !== "object") return node
    if (Array.isArray(node)) {
      const result: unknown[] = []
      for (const child of node) {
        if (child && typeof child === "object") {
          const rec = child as Record<string, unknown>
          if (rec.type === "p" && Array.isArray(rec.children) && rec.children.length === 1) {
            const leaf = rec.children[0] as { text?: unknown }
            if (typeof leaf?.text === "string" && customMap.has(leaf.text.trim())) {
              result.push(customMap.get(leaf.text.trim()))
              continue
            }
          }
        }
        result.push(restore(child))
      }
      return result
    }
    const record = node as Record<string, unknown>
    if (Array.isArray(record.children)) {
      return { ...record, children: restore(record.children) }
    }
    return node
  }

  return restore(rawNodes) as Value
}

function replaceCustomNodesForMarkdown(value: Value, attempt = 0): { value: Value; tokens: Map<string, string> } {
  const tokens = new Map<string, string>()
  let index = 0

  const visit = (node: unknown): unknown => {
    if (!node || typeof node !== "object") return node
    if (Array.isArray(node)) return node.map(visit)
    const record = node as Record<string, unknown>
    const type = typeof record.type === "string" ? record.type : ""
    const isCustom = DocumentNodeRegistry.some((entry) => entry.type === type) || type === "toggle" || type === "pagebreak"
    if (isCustom) {
      const token = `UNDERLEAFCUSTOMBLOCK${attempt}${index++}${crypto.randomUUID().replaceAll("-", "")}`
      tokens.set(token, encodeCustomNode(record))
      return { id: record.id, type: "p", children: [{ text: token }] }
    }
    if (Array.isArray(record.children)) {
      return { ...record, children: record.children.map(visit) }
    }
    return node
  }

  return {
    value: visit(value) as Value,
    tokens,
  }
}

export interface PlateToMarkdownOptions {
  variables?: Array<{ key: string; value: string }>
}

/** Plate value → Markdown. The serializer is driven by StaticEditorKit, so
 * every node with a markdown rule round trips without a custom bridge. */
export function plateToMarkdown(value: Value, options?: PlateToMarkdownOptions): string {
  const transformedValue = options?.variables ? applyVariablesToValue(value, options.variables) : value
  let attempt = 0
  let custom: { value: Value; tokens: Map<string, string> }
  let markdown: string
  while (true) {
    custom = replaceCustomNodesForMarkdown(transformedValue, attempt++)
    const editor = createMarkdownEditor(custom.value)
    markdown = editor.getApi(MarkdownPlugin).markdown.serialize()
    const collision = [...custom.tokens.keys()].some((token) =>
      (markdown.match(new RegExp(token, "g")) ?? []).length > 1)
    if (!collision || attempt >= 4) break
  }
  for (const [token, serialized] of custom.tokens) markdown = markdown.replace(token, serialized)
  return markdown
}

function generateUniqueId(seen: Set<string>): string {
  const base = crypto.randomUUID()
  if (!seen.has(base)) return base
  let collision = 1
  while (true) {
    const hex = (collision++).toString(16).padStart(12, "0")
    const candidate = base.length === 36 ? `${base.slice(0, 24)}${hex}` : `${base}-${collision}`
    if (!seen.has(candidate)) return candidate
  }
}

export function ensureContentIds(value: Value): Value {
  if (!Array.isArray(value) || value.length === 0) {
    return [{ id: crypto.randomUUID(), type: "p", children: [{ text: "" }] }]
  }
  const seen = new Set<string>()

  const visitChild = (node: unknown): unknown => {
    if (!node || typeof node !== "object") return node
    if (Array.isArray(node)) return node.map(visitChild)
    const record = node as Record<string, unknown>
    const isElement = typeof record.type === "string" && Array.isArray(record.children)
    if (!isElement) return record

    let id = typeof record.id === "string" && record.id.trim() ? record.id : generateUniqueId(seen)
    if (seen.has(id)) id = generateUniqueId(seen)
    seen.add(id)

    const children = Array.isArray(record.children) && record.children.length > 0
      ? record.children.map(visitChild)
      : [{ text: "" }]

    return { ...record, id, children }
  }

  return value.map((node) => {
    if (typeof node === "object" && node !== null) {
      const el = node as Record<string, unknown>
      let id = typeof el.id === "string" && el.id.trim() ? el.id : generateUniqueId(seen)
      if (seen.has(id)) id = generateUniqueId(seen)
      seen.add(id)

      const type = typeof el.type === "string" && el.type.length > 0 ? el.type : "p"
      const children = Array.isArray(el.children) && el.children.length > 0
        ? el.children.map(visitChild)
        : [{ text: "" }]

      return { ...el, id, type, children }
    }
    const id = generateUniqueId(seen)
    seen.add(id)
    return { id, type: "p", children: [{ text: "" }] }
  }) as Value
}

/** Markdown → Plate value. Node ids are assigned here so the parsed
 * content satisfies Underleaf's document schema contract immediately. */
export function markdownToPlateValue(markdown: string): Value {
  return ensureContentIds(deserializeMarkdown(markdown))
}

function assignFreshElementIds(value: unknown, usedIds: Set<string>): unknown {
  if (Array.isArray(value)) {
    return value.map((node) => assignFreshElementIds(node, usedIds))
  }
  if (!value || typeof value !== "object") return value
  const node = value as Record<string, unknown>
  const isElement = typeof node.type === "string" && Array.isArray(node.children)
  const children = Array.isArray(node.children)
    ? node.children.map((child) => assignFreshElementIds(child, usedIds))
    : node.children
  if (!isElement) return { ...node, ...(children ? { children } : {}) }

  // Pasted fragments are independent content. Always assigning a fresh id
  // eliminates collisions with the live document and among parser extensions.
  const id = generateUniqueId(usedIds)
  usedIds.add(id)
  return { ...node, id, ...(children ? { children } : {}) }
}

/**
 * Markdown → validated, collision-free Plate fragment for the interactive
 * editor. `null` means the caller should allow Plate's normal plain-text or
 * rich-content paste behaviour instead.
 */
export function markdownPasteToPlateValue(markdown: string, existingIds: Iterable<string>): Value | null {
  if (!isClearlyStructuredMarkdown(markdown) || hasUnsafeMarkdownPasteSyntax(markdown)) return null
  try {
    const usedIds = new Set(existingIds)
    const value = assignFreshElementIds(markdownToPlateValue(markdown), usedIds) as Value
    const parsed = CONTENT_SCHEMA.safeParse(value)
    return parsed.success ? parsed.data as Value : null
  } catch {
    return null
  }
}

/** Shared Markdown file-import path used by every entry point. */
export interface MarkdownImportOptions {
  /** Set false when the caller must persist the draft before uploading assets. */
  materialize?: boolean
}

export async function importMarkdownToPlateValue(
  markdown: string,
  draftId: string,
  signal?: AbortSignal,
  options: MarkdownImportOptions = {},
): Promise<Value> {
  const value = markdownToPlateValue(markdown)
  if (options.materialize !== false) await materializeMarkdownImages(value, draftId, signal)
  return value
}

export class MarkdownAssetError extends Error {
  constructor(public readonly failures: string[]) {
    super(`Could not import ${failures.length} Markdown image${failures.length === 1 ? "" : "s"}.`)
    this.name = "MarkdownAssetError"
  }
}

function isAbortError(error: unknown): boolean {
  return !!error && typeof error === "object" && (error as { name?: unknown }).name === "AbortError"
}

function isImportableImageUrl(url: string): boolean {
  return url.startsWith("/") || /^https?:\/\//i.test(url)
}

/**
 * Resolve Markdown image URLs into durable draft uploads before saving an
 * imported document. Embedded data URLs remain embedded; remote and app-local
 * URLs are fetched once and stored under the new draft so later PDF exports do
 * not depend on the original Markdown host or its CORS policy.
 */
export async function materializeMarkdownImages(
  value: Value,
  draftId: string,
  signal?: AbortSignal,
): Promise<Value> {
  const failures: string[] = []
  const imageNodes: Array<{ node: Record<string, unknown>; index: number }> = []
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return
    const record = node as Record<string, unknown>
    if (record.type === "img") imageNodes.push({ node: record, index: imageNodes.length })
    if (Array.isArray(record.children)) record.children.forEach(visit)
  }
  value.forEach(visit)

  let next = 0
  const worker = async () => {
    while (next < imageNodes.length) {
      const { node, index } = imageNodes[next++]
      if (signal?.aborted) throw new DOMException("Markdown import aborted", "AbortError")
      const url = typeof node.url === "string" ? node.url : typeof node.imageUrl === "string" ? node.imageUrl : ""
      if (!url || url.startsWith("data:")) continue
      if (!isImportableImageUrl(url)) {
        failures.push(`Image ${index + 1} uses a relative path (${url}); choose an embedded data URL or an absolute image URL.`)
        continue
      }
      try {
        const response = await fetch(url, { signal })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const blob = await response.blob()
        if (!blob.type.startsWith("image/")) throw new Error("the response was not an image")
        const filename = url.split("/").pop()?.split("?")[0] || `markdown-image-${index + 1}.png`
        const file = new File([blob], filename, { type: blob.type })
        const uploadKey = typeof node.id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(node.id)
          ? node.id
          : crypto.randomUUID()
        node.id = uploadKey
        const result = await uploadWithRetry(uploadKey, file, {
          type: "draft-image",
          draftId,
          compress: true,
          signal,
        })
        node.url = result.url
        delete node.imageUrl
        delete node.file
      } catch (error) {
        if (isAbortError(error)) throw error
        failures.push(`Image ${index + 1} (${url}) could not be fetched or stored: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(3, imageNodes.length) }, worker))
  if (failures.length > 0) throw new MarkdownAssetError(failures)
  return value
}

/**
 * The sole Markdown boundary for imports, paste, templates, and AI output.
 * Keeping these operations together prevents one caller from assigning ids or
 * materializing media differently from another.
 */
export const PlateMarkdownCodec = Object.freeze({
  serialize: plateToMarkdown,
  deserialize: markdownToPlateValue,
  deserializeFragment: markdownPasteToPlateValue,
  import: importMarkdownToPlateValue,
  materializeMedia: materializeMarkdownImages,
  validate: (value: Value) => CONTENT_SCHEMA.safeParse(value),
})
