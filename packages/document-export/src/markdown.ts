import type { AnyPluginConfig, TElement, TText, Value } from "platejs"

import { MarkdownPlugin, getMergedOptionsDeserialize, htmlToJsx, mdastToSlate } from "@platejs/markdown"
import { unified } from "unified"
import remarkParse from "remark-parse"
import type { Root } from "mdast"
import { ensureContentIds } from "@underleaf/document-core"

import { createEditorCodecContext } from "./editor-codec-context"
import { mapMarkdownProse, markdownOpaqueRanges } from "./markdown-syntax"
import { canonicalizeForCodec } from "./document-ir"
import { CONTENT_SCHEMA, findTreeBoundsIssue } from "@underleaf/document-core/schema"
import { hasUnsafeMarkdownPasteSyntax, isClearlyStructuredMarkdown } from "./markdown-paste-heuristics"
import {
  CUSTOM_DOCUMENT_NODE_DEFINITIONS,
  findCustomDocumentNodeDefinition,
  findCustomDocumentNodeDefinitionByMarkdownTag,
} from "./custom-node-definitions"
import { freshenFragmentIds, isNodeRecord, nodeType } from "./node-utils"
import { applyVariablesToValue } from "./variables"

export { hasUnsafeMarkdownPasteSyntax, isClearlyStructuredMarkdown } from "./markdown-paste-heuristics"

function createMarkdownEditor(value: Value | undefined, plugins: readonly AnyPluginConfig[]) {
  return createEditorCodecContext(value, plugins).editor
}

/** Container and structural nodes that travel through Markdown as one encoded tag, keyed by tag name. */
const STRUCTURAL_TAGS: Readonly<Record<string, string>> = { "underleaf-toggle": "toggle", "underleaf-pagebreak": "pagebreak", "underleaf-theorem": "theorem" }
const STRUCTURAL_TAG_BY_TYPE: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(STRUCTURAL_TAGS).map(([tag, type]) => [type, tag]))

const CUSTOM_MARKDOWN_TAG = new RegExp(
  `<(${[...CUSTOM_DOCUMENT_NODE_DEFINITIONS.map((node) => node.markdownTag), ...Object.keys(STRUCTURAL_TAGS)].join("|")}) data-underleaf="([^"]*)"\\s*/>`,
  "g",
)

function encodeJson(obj: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(obj))
  let binary = ""
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary)
}

function encodeCustomNode(node: Record<string, unknown>, markdownTag: string): string {
  return `<${markdownTag} data-underleaf="${encodeJson(node)}" />`
}

function decodeCustomNode(tag: string, encoded: string): Record<string, unknown> | null {
  try {
    const binary = atob(encoded)
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
    const parsed = JSON.parse(new TextDecoder().decode(bytes))
    if (!isNodeRecord(parsed)) return null
    if (Object.hasOwn(STRUCTURAL_TAGS, tag) && STRUCTURAL_TAGS[tag] === parsed.type && Array.isArray(parsed.children)) return parsed
    const descriptor = findCustomDocumentNodeDefinitionByMarkdownTag(tag)
    if (!descriptor || parsed.type !== descriptor.type || !Array.isArray(parsed.children)) return null
    const validated = descriptor.dataSchema.safeParse(parsed)
    if (!validated.success) return null
    return parsed
  } catch {
    return null
  }
}

export function deserializeMarkdown(markdown: string, plugins: readonly AnyPluginConfig[]): Value {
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

  const editor = createMarkdownEditor(undefined, plugins)
  const parse = (withoutMdx = false): Value => {
    const options = getMergedOptionsDeserialize(editor, { withoutMdx })
    const parser = unified().use(remarkParse).use({ plugins: options.remarkPlugins })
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

  // The IR boundary above has already normalized nodes into elements and text
  // leaves. Traverse that typed tree rather than revalidating impossible shapes.
  const restore = (nodes: readonly (TElement | TText)[]): Array<TElement | TText> => nodes.flatMap((node) => {
    if (node.type === "p" && Array.isArray(node.children) && node.children.length === 1) {
      const leaf = node.children[0] as TElement | TText
      if (typeof leaf.text === "string") {
        const text = leaf.text
        if ([...customMap.keys()].some(token => text.includes(token))) {
          const pattern = new RegExp(`(${[...customMap.keys()].join("|")})`, "g")
          return text.split(pattern).flatMap((part): Array<TElement | TText> => {
            const custom = customMap.get(part)
            if (custom) return [structuredClone(custom) as TElement]
            return part.trim() ? [{ type: "p", children: [{ text: part }] }] : []
          })
        }
      }
    }
    return [Array.isArray(node.children) ? { ...node, children: restore(node.children) } : node]
  })

  return restore(rawNodes) as Value
}

function replaceCustomNodesForMarkdown(value: Value, attempt = 0): { value: Value; tokens: Map<string, string> } {
  const tokens = new Map<string, string>()
  let index = 0

  const visit = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(visit)
    if (!isNodeRecord(node)) return node
    const type = nodeType(node)
    const descriptor = findCustomDocumentNodeDefinition(type)
    const markdownTag = descriptor?.markdownTag
      ?? STRUCTURAL_TAG_BY_TYPE[type]
    if (markdownTag) {
      const token = `UNDERLEAFCUSTOMBLOCK${attempt}${index++}${crypto.randomUUID().replaceAll("-", "")}`
      tokens.set(token, encodeCustomNode(node, markdownTag))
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
export function plateToMarkdown(value: Value, options: PlateToMarkdownOptions | undefined, plugins: readonly AnyPluginConfig[]): string {
  const transformedValue = options?.variables ? applyVariablesToValue(value, options.variables) : value
  let attempt = 0
  let custom: { value: Value; tokens: Map<string, string> }
  let markdown: string
  while (true) {
    custom = replaceCustomNodesForMarkdown(transformedValue, attempt++)
    const editor = createMarkdownEditor(canonicalizeForCodec(custom.value), plugins)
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
export function markdownToPlateValue(markdown: string, plugins: readonly AnyPluginConfig[]): Value {
  return ensureContentIds(deserializeMarkdown(markdown, plugins))
}

/**
 * Markdown → validated, collision-free Plate fragment for the interactive
 * editor. `null` means the caller should allow Plate's normal plain-text or
 * rich-content paste behaviour instead.
 */
export function markdownPasteToPlateValue(markdown: string, existingIds: Iterable<string>, options: { explicit?: boolean } = {}, plugins: readonly AnyPluginConfig[]): Value | null {
  if ((!options.explicit && !isClearlyStructuredMarkdown(markdown)) || hasUnsafeMarkdownPasteSyntax(markdown)) return null
  try {
    const value = freshenFragmentIds(markdownToPlateValue(markdown, plugins), existingIds)
    const parsed = CONTENT_SCHEMA.safeParse(value)
    return parsed.success ? parsed.data as Value : null
  } catch {
    return null
  }
}


export interface MarkdownCodecRuntime {
  plugins: readonly AnyPluginConfig[]
}

/** Bind a canonical codec to an explicit Plate plugin set. Browser adapters
 * provide the complete static UI kit; Node can use the UI-free package kit. */
export function createMarkdownCodec(runtime: MarkdownCodecRuntime) {
  const plugins = runtime.plugins
  return Object.freeze({
    plateToMarkdown: (value: Value, options?: PlateToMarkdownOptions) => plateToMarkdown(value, options, plugins),
    markdownToPlateValue: (markdown: string) => markdownToPlateValue(markdown, plugins),
    markdownPasteToPlateValue: (markdown: string, existingIds: Iterable<string>, options?: { explicit?: boolean }) => markdownPasteToPlateValue(markdown, existingIds, options, plugins),
    validate: (value: Value) => CONTENT_SCHEMA.safeParse(value),
  })
}
