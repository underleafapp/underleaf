import type { Value } from "platejs"

import { MarkdownPlugin } from "@platejs/markdown"
import { createStaticEditor } from "platejs/static"

import { StaticEditorKit } from "@/editor/static-editor-kit"
import { uploadWithRetry } from "@/lib/upload-service"
import { CONTENT_SCHEMA } from "@/editor/document/schema"
import { hasUnsafeMarkdownPasteSyntax, isClearlyStructuredMarkdown } from "@/editor/markdown-paste-heuristics"
import { DocumentNodeRegistry } from "@/editor/document/node-registry"

export { hasUnsafeMarkdownPasteSyntax, isClearlyStructuredMarkdown } from "@/editor/markdown-paste-heuristics"

function createMarkdownEditor(value?: Value) {
  return createStaticEditor({ plugins: StaticEditorKit, ...(value ? { value } : {}) })
}

const CUSTOM_MARKDOWN_TAG = new RegExp(
  `<(${DocumentNodeRegistry.map((node) => node.markdownTag).join("|")}) data-underleaf="([A-Za-z0-9+/=]+)"\\s*/>`,
  "g",
)

function encodeCustomNode(node: Record<string, unknown>): string {
  const descriptor = DocumentNodeRegistry.find((entry) => entry.type === node.type)
  if (!descriptor) throw new Error(`Unsupported custom Markdown node: ${String(node.type)}`)
  const bytes = new TextEncoder().encode(JSON.stringify(node))
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return `<${descriptor.markdownTag} data-underleaf="${btoa(binary)}" />`
}

function decodeCustomNode(tag: string, encoded: string): Record<string, unknown> | null {
  try {
    const binary = atob(encoded)
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
    const parsed = JSON.parse(new TextDecoder().decode(bytes))
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null
    const node = parsed as Record<string, unknown>
    const descriptor = DocumentNodeRegistry.find((entry) => entry.markdownTag === tag)
    if (!descriptor || node.type !== descriptor.type || !Array.isArray(node.children)) return null
    return node
  } catch {
    return null
  }
}

function deserializeMarkdown(markdown: string): Value {
  const segments: Value = []
  let start = 0
  let match: RegExpExecArray | null
  CUSTOM_MARKDOWN_TAG.lastIndex = 0
  while ((match = CUSTOM_MARKDOWN_TAG.exec(markdown))) {
    const before = markdown.slice(start, match.index)
    if (before.trim()) {
      const editor = createMarkdownEditor()
      segments.push(...editor.getApi(MarkdownPlugin).markdown.deserialize(before))
    }
    const custom = decodeCustomNode(match[1], match[2])
    if (custom) segments.push(custom as Value[number])
    else {
      const editor = createMarkdownEditor()
      segments.push(...editor.getApi(MarkdownPlugin).markdown.deserialize(match[0]))
    }
    start = match.index + match[0].length
  }
  const rest = markdown.slice(start)
  if (rest.trim() || segments.length === 0) {
    const editor = createMarkdownEditor()
    segments.push(...editor.getApi(MarkdownPlugin).markdown.deserialize(rest))
  }
  return segments
}

function replaceCustomNodesForMarkdown(value: Value, attempt = 0): { value: Value; tokens: Map<string, string> } {
  const tokens = new Map<string, string>()
  let index = 0
  return {
    value: value.map((node) => {
      const record = node as Record<string, unknown>
      const type = typeof record.type === "string" ? record.type : ""
      if (!DocumentNodeRegistry.some((entry) => entry.type === type)) return node
      // Letters/digits only: Markdown serializers do not escape this token.
      // Include an attempt nonce so literal user text cannot predictably
      // collide with a replacement marker. plateToMarkdown also verifies the
      // serialized marker count before accepting the candidate.
      const token = `UNDERLEAFCUSTOMBLOCK${attempt}${index++}${crypto.randomUUID().replaceAll("-", "")}`
      tokens.set(token, encodeCustomNode(record))
      return { id: record.id, type: "p", children: [{ text: token }] }
    }),
    tokens,
  }
}

/** Plate value → Markdown. The serializer is driven by StaticEditorKit, so
 * every node with a markdown rule round trips without a custom bridge. */
export function plateToMarkdown(value: Value): string {
  let attempt = 0
  let custom: { value: Value; tokens: Map<string, string> }
  let markdown: string
  while (true) {
    custom = replaceCustomNodesForMarkdown(value, attempt++)
    const editor = createMarkdownEditor(custom.value)
    markdown = editor.getApi(MarkdownPlugin).markdown.serialize()
    const collision = [...custom.tokens.keys()].some((token) =>
      (markdown.match(new RegExp(token, "g")) ?? []).length > 1)
    if (!collision || attempt >= 4) break
  }
  for (const [token, serialized] of custom.tokens) markdown = markdown.replace(token, serialized)
  return markdown
}

export function ensureContentIds(value: Value): Value {
  if (!Array.isArray(value) || value.length === 0) {
    return [{ id: crypto.randomUUID(), type: "p", children: [{ text: "" }] }]
  }
  return value.map((node) => {
    if (typeof node === "object" && node !== null) {
      const el = node as Record<string, unknown>
      return {
        ...el,
        id: typeof el.id === "string" && el.id.length > 0 ? el.id : crypto.randomUUID(),
        type: typeof el.type === "string" && el.type.length > 0 ? el.type : "p",
        children: Array.isArray(el.children) && el.children.length > 0 ? el.children : [{ text: "" }],
      }
    }
    return { id: crypto.randomUUID(), type: "p", children: [{ text: "" }] }
  })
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
  const generated = crypto.randomUUID()
  let id = generated
  let collision = 1
  // Test environments and hardened browser contexts can supply a deterministic
  // UUID shim. Suffix rather than repeatedly calling it forever.
  while (usedIds.has(id)) id = `${generated}-${collision++}`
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
        const result = await uploadWithRetry(String(node.id || `markdown-image-${index + 1}`), file, {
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
