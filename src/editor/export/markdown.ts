import type { Value } from "platejs"

import { MarkdownPlugin, getMergedOptionsDeserialize, htmlToJsx, mdastToSlate } from "@platejs/markdown"
import { unified } from "unified"
import remarkParse from "remark-parse"
import type { Root } from "mdast"
import { ensureContentIds } from "@underleaf/document-core"

import { createEditorCodecContext } from "./editor-codec-context"
import { mapMarkdownProse, markdownOpaqueRanges } from "../markdown-syntax"
import { canonicalizeForCodec } from "./document-ir"
import { assetService } from "@/lib/asset-service"
import { CONTENT_SCHEMA, findTreeBoundsIssue } from "@/editor/document/schema"
import { hasUnsafeMarkdownPasteSyntax, isClearlyStructuredMarkdown } from "@/editor/markdown-paste-heuristics"
import {
  CUSTOM_DOCUMENT_NODE_DEFINITIONS,
  findCustomDocumentNodeDefinition,
  findCustomDocumentNodeDefinitionByMarkdownTag,
} from "@/editor/document/custom-node-definitions"
import { firstNodeString, freshenFragmentIds, isNodeRecord, nodeId, nodeType } from "@/editor/document/node-utils"
import { applyVariablesToValue } from "@/lib/templates/variables"

export { hasUnsafeMarkdownPasteSyntax, isClearlyStructuredMarkdown } from "@/editor/markdown-paste-heuristics"

function createMarkdownEditor(value?: Value) {
  return createEditorCodecContext(value).editor
}

const CUSTOM_MARKDOWN_TAG = new RegExp(
  `<(${[...CUSTOM_DOCUMENT_NODE_DEFINITIONS.map((node) => node.markdownTag), "underleaf-toggle", "underleaf-pagebreak"].join("|")}) data-underleaf="([^"]*)"\\s*/>`,
  "g",
)

function encodeJson(obj: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(obj))
  let binary = ""
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary)
}

function encodeCustomNode(node: Record<string, unknown>): string {
  const descriptor = findCustomDocumentNodeDefinition(nodeType(node))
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
    if (!isNodeRecord(parsed)) return null
    const node = parsed
    if (tag === "underleaf-toggle" && node.type === "toggle" && Array.isArray(node.children)) return node
    if (tag === "underleaf-pagebreak" && node.type === "pagebreak" && Array.isArray(node.children)) return node
    const descriptor = findCustomDocumentNodeDefinitionByMarkdownTag(tag)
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
  const opaque = markdownOpaqueRanges(markdown)
  const cleanMarkdown = markdown.replace(CUSTOM_MARKDOWN_TAG, (match, tag, payload, offset: number) => {
    if (opaque.some(range => offset >= range.start && offset < range.end)) return match
    const precedingSlashes = markdown.slice(0, offset).match(/\\+$/)?.[0].length ?? 0
    if (precedingSlashes % 2 === 1) return match
    const decoded = decodeCustomNode(tag, payload)
    const valid = decoded && !findTreeBoundsIssue([decoded]) && CONTENT_SCHEMA.safeParse(ensureContentIds([decoded] as Value)).success
    const node = valid ? decoded : { type: "p", children: [{ text: match }] }
    let token = `UNDERLEAFCUSTOMTOKEN${tokenIndex++}${crypto.randomUUID().replaceAll("-", "")}`
    while (markdown.includes(token)) token += "X"
    customMap.set(token, node)
    return token
  })

  const editor = createMarkdownEditor()
  const parse = (withoutMdx = false): Value => {
    const options = getMergedOptionsDeserialize(editor, { withoutMdx })
    const parser = unified().use(remarkParse).use(options.remarkPlugins ?? [])
    // Upstream HTML-to-JSX normalization also rewrites fenced and inline code.
    const source = withoutMdx ? cleanMarkdown : mapMarkdownProse(cleanMarkdown, htmlToJsx)
    const tree = parser.runSync(parser.parse(source)) as Root
    return mdastToSlate(tree, options).map(node => "text" in node
      ? { type: "p", children: [node] } : node) as Value
  }
  let parsed: Value
  try { parsed = parse() } catch { parsed = parse(true) }
  const rawNodes = canonicalizeForCodec(parsed)
  if (customMap.size === 0) return rawNodes

  const restore = (node: unknown): unknown => {
    if (!node || typeof node !== "object") return node
    if (Array.isArray(node)) {
      const result: unknown[] = []
      for (const child of node) {
        if (isNodeRecord(child)) {
          if (nodeType(child) === "p" && Array.isArray(child.children) && child.children.length === 1) {
            const leaf = child.children[0] as { text?: unknown }
            if (typeof leaf?.text === "string" && [...customMap.keys()].some(token => (leaf.text as string).includes(token))) {
              const pattern = new RegExp(`(${[...customMap.keys()].join("|")})`, "g")
              for (const part of leaf.text.split(pattern)) {
                if (customMap.has(part)) result.push(structuredClone(customMap.get(part)))
                else if (part.trim()) result.push({ type: "p", children: [{ text: part }] })
              }
              continue
            }
          }
        }
        result.push(restore(child))
      }
      return result
    }
    if (!isNodeRecord(node)) return node
    if (Array.isArray(node.children)) {
      return { ...node, children: restore(node.children) }
    }
    return node
  }

  return restore(rawNodes) as Value
}

function replaceCustomNodesForMarkdown(value: Value, attempt = 0): { value: Value; tokens: Map<string, string> } {
  const tokens = new Map<string, string>()
  let index = 0

  const visit = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(visit)
    if (!isNodeRecord(node)) return node
    const type = nodeType(node)
    const isCustom = Boolean(findCustomDocumentNodeDefinition(type)) || type === "toggle" || type === "pagebreak"
    if (isCustom) {
      const token = `UNDERLEAFCUSTOMBLOCK${attempt}${index++}${crypto.randomUUID().replaceAll("-", "")}`
      tokens.set(token, encodeCustomNode(node))
      return { id: node.id, type: "p", children: [{ text: token }] }
    }
    if (Array.isArray(node.children)) {
      return { ...node, children: node.children.map(visit) }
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
    const editor = createMarkdownEditor(canonicalizeForCodec(custom.value))
    markdown = editor.getApi(MarkdownPlugin).markdown.serialize()
    const collision = [...custom.tokens.keys()].some((token) =>
      (markdown.match(new RegExp(token, "g")) ?? []).length > 1)
    if (!collision || attempt >= 4) break
  }
  for (const [token, serialized] of custom.tokens) markdown = markdown.replace(token, serialized)
  return markdown
}

/** Markdown → Plate value. Node ids are assigned here so the parsed
 * content satisfies Underleaf's document schema contract immediately. */
export function markdownToPlateValue(markdown: string): Value {
  return ensureContentIds(deserializeMarkdown(markdown))
}

/**
 * Markdown → validated, collision-free Plate fragment for the interactive
 * editor. `null` means the caller should allow Plate's normal plain-text or
 * rich-content paste behaviour instead.
 */
export function markdownPasteToPlateValue(markdown: string, existingIds: Iterable<string>, options: { explicit?: boolean } = {}): Value | null {
  if ((!options.explicit && !isClearlyStructuredMarkdown(markdown)) || hasUnsafeMarkdownPasteSyntax(markdown)) return null
  try {
    const value = freshenFragmentIds(markdownToPlateValue(markdown), existingIds)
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
  return isNodeRecord(error) && error.name === "AbortError"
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
    if (!isNodeRecord(node)) return
    if (nodeType(node) === "img") imageNodes.push({ node, index: imageNodes.length })
    if (Array.isArray(node.children)) node.children.forEach(visit)
  }
  value.forEach(visit)

  let next = 0
  const worker = async () => {
    while (next < imageNodes.length) {
      const { node, index } = imageNodes[next++]
      if (signal?.aborted) throw new DOMException("Markdown import aborted", "AbortError")
      const url = firstNodeString(node, ["url", "imageUrl"]) ?? ""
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
        const existingId = nodeId(node)
        const uploadKey = existingId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(existingId)
          ? existingId
          : crypto.randomUUID()
        node.id = uploadKey
        const result = await assetService.upload(uploadKey, file, {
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
