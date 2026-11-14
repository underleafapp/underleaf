import { createHash, randomUUID } from "node:crypto"
import { File } from "node:buffer"
import { extname } from "node:path"
import type { DocumentAsset } from "@underleaf/application-core/render"
import type { Diagnostic } from "@underleaf/contracts/agent/results"
import type { NativeDocumentState } from "@underleaf/document-core/operations"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import { validateNativeDocumentState } from "@underleaf/document-core/operations"
import { underleafMarkdown } from "@underleaf/document-export/headless-underleaf-markdown"
import { importModelToPlateValue } from "@underleaf/document-export/import-model-mapper"
import { EXTENSION_TO_LANGUAGE } from "@underleaf/document-export/language-map"
import type { ImportItem } from "@underleaf/document-export/import-model"
import type { ImportSourceFormat } from "./source"
import type { ImportWorkerResult } from "./worker-protocol"
import { MAX_IMPORT_ASSET_BYTES, MAX_IMPORT_ASSET_COUNT, MAX_IMPORT_TOTAL_ASSET_BYTES } from "./asset-limits"
import { RuntimeError } from "../errors"

const ASSET_URL_PREFIX = "underleaf-asset://"
const SAFE_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"])

export interface BuiltImportCandidate {
  candidate: NativeDocumentState
  assets: DocumentAsset[]
  diagnostics: Diagnostic[]
  pageCount: number
}

function digest(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex")
}

function filenameTitle(fileName: string): string {
  const title = fileName.replace(/\.(?:pdf|docx|md|markdown|mdown|underleaf|json|html?|txt|typ|tex|[a-z0-9]+)$/i, "").trim()
  return (title || "Imported document").slice(0, 500)
}

function visitImages(content: unknown): Record<string, unknown>[] {
  if (!Array.isArray(content)) return []
  const images: Record<string, unknown>[] = []
  const pending: unknown[] = [...content].reverse()
  while (pending.length > 0) {
    const value = pending.pop()
    if (!value || typeof value !== "object" || Array.isArray(value)) continue
    const node = value as Record<string, unknown>
    if (node.type === "img") images.push(node)
    if (Array.isArray(node.children)) {
      for (let index = node.children.length - 1; index >= 0; index -= 1) pending.push(node.children[index])
    }
  }
  return images
}

function imageNodeUrl(node: Record<string, unknown>): string | undefined {
  for (const key of ["url", "imageUrl"]) {
    if (typeof node[key] === "string") return node[key] as string
  }
  return undefined
}

function isSafeRetainedImageUrl(value: string): boolean {
  if (value.startsWith(ASSET_URL_PREFIX)) return true
  if (value.includes("\\")) return false
  try {
    const parsed = new URL(value)
    return parsed.protocol === "http:" || parsed.protocol === "https:"
  } catch {
    try {
      const path = decodeURIComponent(value).split(/[?#]/, 1)[0] ?? ""
      return !value.startsWith("//") && !path.split("/").includes("..")
    } catch {
      return false
    }
  }
}

function dataUrlBytes(value: string): { mimeType: string; bytes: Uint8Array } | null {
  const match = /^data:([^;,]+)(;base64)?,([\s\S]*)$/i.exec(value)
  if (!match) return null
  const mimeType = match[1].toLowerCase()
  if (!SAFE_IMAGE_TYPES.has(mimeType)) return null
  try {
    let bytes: Uint8Array
    if (match[2]) {
      const encoded = match[3].replace(/\s+/g, "")
      if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) return null
      bytes = Uint8Array.from(Buffer.from(encoded, "base64"))
    } else {
      const output: number[] = []
      for (let index = 0; index < match[3].length; index += 1) {
        if (match[3][index] === "%") {
          const pair = match[3].slice(index + 1, index + 3)
          if (!/^[\da-f]{2}$/i.test(pair)) return null
          output.push(Number.parseInt(pair, 16))
          index += 2
        } else {
          const codePoint = match[3].codePointAt(index)
          if (codePoint === undefined) return null
          const encoded = new TextEncoder().encode(String.fromCodePoint(codePoint))
          output.push(...encoded)
          if (codePoint > 0xffff) index += 1
        }
      }
      bytes = Uint8Array.from(output)
    }
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMPORT_ASSET_BYTES) return null
    return { mimeType, bytes }
  } catch {
    return null
  }
}

function pushDataUrlAssets(
  content: unknown,
  diagnostics: Diagnostic[],
): DocumentAsset[] {
  const assets: DocumentAsset[] = []
  let totalBytes = 0
  for (const node of visitImages(content)) {
    const url = imageNodeUrl(node)
    if (!url) continue
    if (url.startsWith("data:")) {
      const decoded = dataUrlBytes(url)
      if (!decoded || assets.length >= MAX_IMPORT_ASSET_COUNT || totalBytes + decoded.bytes.byteLength > MAX_IMPORT_TOTAL_ASSET_BYTES) {
        delete node.url
        delete node.imageUrl
        delete node.preview
        diagnostics.push({
          code: "import-image-invalid",
          severity: "warning",
          message: `Image ${typeof node.id === "string" ? node.id : "in the source document"} could not be safely embedded and was skipped.`,
        })
        continue
      }
      if (typeof node.id !== "string" || !node.id) {
        throw new RuntimeError("DOCUMENT_INVALID", "An embedded image has no stable node ID.")
      }
      const hash = digest(decoded.bytes)
      const assetId = `import-${randomUUID()}`
      node.url = `${ASSET_URL_PREFIX}${assetId}`
      delete node.imageUrl
      delete node.preview
      delete node.file
      assets.push({ nodeId: node.id, assetId, mimeType: decoded.mimeType, sha256: hash, bytes: decoded.bytes })
      totalBytes += decoded.bytes.byteLength
      continue
    }
    if (url.startsWith(ASSET_URL_PREFIX)) {
      diagnostics.push({
        code: "import-image-bytes-missing",
        severity: "warning",
        message: `Image ${typeof node.id === "string" ? node.id : "in the source document"} references an asset that was not included with the import file.`,
      })
      continue
    }
    if (/^https?:\/\//i.test(url) || url.startsWith("/")) {
      if (!isSafeRetainedImageUrl(url)) {
        delete node.url
        delete node.imageUrl
        delete node.preview
        diagnostics.push({
          code: "import-image-url-unsafe",
          severity: "warning",
          message: `Image ${typeof node.id === "string" ? node.id : "in the source document"} uses an unsafe URL and was skipped.`,
        })
        continue
      }
      diagnostics.push({
        code: "import-image-external",
        severity: "warning",
        message: `Image ${typeof node.id === "string" ? node.id : "in the source document"} references external media; its bytes were not downloaded.`,
      })
      continue
    }
    if (!isSafeRetainedImageUrl(url)) {
      delete node.url
      delete node.imageUrl
      delete node.preview
      diagnostics.push({
        code: "import-image-url-unsafe",
        severity: "warning",
        message: `Image ${typeof node.id === "string" ? node.id : "in the source document"} uses an unsafe URL and was skipped.`,
      })
    }
  }
  return assets
}

function buildFromWorkerResult(result: ImportWorkerResult): BuiltImportCandidate {
  const diagnostics = [...result.diagnostics]
  const imageEntries: Array<{ itemId?: string; image: NonNullable<ImportWorkerResult["items"][number]["image"]> }> = []
  const items = result.items.map(({ item, image }) => {
    if (!image) return item as ImportItem
    if (item.kind !== "image") throw new RuntimeError("INTERNAL", "An import image payload is attached to a non-image item.")
    const fileBytes = new ArrayBuffer(image.bytes.byteLength)
    new Uint8Array(fileBytes).set(image.bytes)
    const file = new File([fileBytes], image.fileName, { type: image.mimeType })
    imageEntries.push({ itemId: item.id, image })
    return { ...item, file, preview: `${ASSET_URL_PREFIX}pending-${imageEntries.length}` } as ImportItem
  })

  const content = importModelToPlateValue(items) as unknown as NativeDocumentState["content"]
  const imageNodes = visitImages(content)
  if (imageNodes.length !== imageEntries.length) {
    throw new RuntimeError("DOCUMENT_INVALID", "Imported image assets did not match the generated document nodes.")
  }

  const assets: DocumentAsset[] = []
  let totalBytes = 0
  for (const [index, entry] of imageEntries.entries()) {
    const imageNode = imageNodes[index]
    const { image } = entry
    if (image.bytes.byteLength > MAX_IMPORT_ASSET_BYTES || totalBytes + image.bytes.byteLength > MAX_IMPORT_TOTAL_ASSET_BYTES) {
      throw new RuntimeError("INVALID_INPUT", "Imported image assets exceed the configured size limits.")
    }
    if (assets.length >= MAX_IMPORT_ASSET_COUNT) throw new RuntimeError("INVALID_INPUT", "A review may contain at most 100 image assets.")
    if (typeof imageNode.id !== "string" || !imageNode.id) throw new RuntimeError("DOCUMENT_INVALID", "An imported image has no stable node ID.")
    const assetId = `import-${randomUUID()}`
    imageNode.url = `${ASSET_URL_PREFIX}${assetId}`
    delete imageNode.preview
    delete imageNode.file
    const asset: DocumentAsset = {
      nodeId: imageNode.id,
      assetId,
      mimeType: image.mimeType,
      sha256: digest(image.bytes),
      bytes: image.bytes,
      ...(image.width ? { width: image.width } : {}),
      ...(image.height ? { height: image.height } : {}),
    }
    assets.push(asset)
    totalBytes += image.bytes.byteLength
  }

  const validated = validateNativeDocumentState({
    content,
    title: result.title.trim().slice(0, 500) || "Imported document",
    publishing: {},
    variables: [],
  })
  if (!validated.success) throw new RuntimeError("DOCUMENT_INVALID", `Imported document content is invalid: ${validated.error}`)
  const normalizedDiagnostics: Diagnostic[] = diagnostics.map((diagnostic) => ({
    code: diagnostic.code,
    severity: diagnostic.severity,
    message: diagnostic.message,
    ...(diagnostic.path ? { path: Array.from(diagnostic.path) } : {}),
  }))
  return {
    candidate: validated.state,
    assets,
    diagnostics: normalizedDiagnostics,
    pageCount: result.pageCount,
  }
}

function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "")
  } catch (error) {
    throw new RuntimeError("INVALID_INPUT", "The import source is not valid UTF-8 text.", { cause: error })
  }
}

function firstHeadingText(content: readonly unknown[]): string | undefined {
  const first = content.find((node): node is { type: string; children: unknown[] } => typeof node === "object" && node !== null && (node as { type?: unknown }).type === "h1")
  const text = first ? headingPlainText(first) : ""
  return text || undefined
}

function headingPlainText(node: unknown): string {
  if (!node || typeof node !== "object") return ""
  const record = node as { text?: unknown; children?: unknown }
  if (typeof record.text === "string") return record.text
  return Array.isArray(record.children) ? record.children.map(headingPlainText).join("") : ""
}

/**
 * Markdown files come from chat tools and Claude Docs as often as from people,
 * so they go through the shared Underleaf Markdown parser in `chatExport` mode:
 * math in any of the four delimiter styles, prices like "$5 and $10" kept as
 * text, front matter, footnotes, tables and nested lists.
 */
function buildMarkdownCandidate(fileName: string, bytes: Uint8Array): BuiltImportCandidate {
  let parsed: ReturnType<typeof underleafMarkdown.parse>
  try {
    parsed = underleafMarkdown.parse(decodeText(bytes), { chatExport: true, knownBareCitationsOnly: true })
  } catch (error) {
    if (error instanceof RuntimeError) throw error
    throw new RuntimeError("INVALID_INPUT", `Could not parse Markdown: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
  }
  const content = parsed.content as unknown as NativeDocumentState["content"]
  const diagnostics: Diagnostic[] = parsed.diagnostics.map((item) => ({
    code: item.code,
    severity: item.severity,
    message: item.message,
    ...(item.path ? { path: item.path } : {}),
  }))
  const assets = pushDataUrlAssets(content, diagnostics)
  const publishing: Record<string, unknown> = {}
  if (parsed.frontMatter) publishing.frontMatter = parsed.frontMatter
  if (parsed.numberSections) publishing.headingNumbering = "1"
  const title = parsed.frontMatter?.title || firstHeadingText(content) || filenameTitle(fileName)
  const validated = validateNativeDocumentState({ content, title: title.slice(0, 500), publishing, variables: [] })
  if (!validated.success) throw new RuntimeError("DOCUMENT_INVALID", `Imported Markdown produced invalid document content: ${validated.error}`)
  return { candidate: validated.state, assets, diagnostics, pageCount: 1 }
}

function buildHtmlCandidate(fileName: string, result?: ImportWorkerResult, label = "HTML"): BuiltImportCandidate {
  if (!result?.content) throw new RuntimeError("INTERNAL", `${label} import returned no document content.`)
  const content = structuredClone(result.content) as NativeDocumentState["content"]
  const diagnostics: Diagnostic[] = result.diagnostics.map((diagnostic) => ({
    code: diagnostic.code,
    severity: diagnostic.severity,
    message: diagnostic.message,
    ...(diagnostic.path ? { path: Array.from(diagnostic.path) } : {}),
  }))
  const assets = pushDataUrlAssets(content, diagnostics)
  const validated = validateNativeDocumentState({ content, title: result.title || filenameTitle(fileName), publishing: {}, variables: [] })
  if (!validated.success) throw new RuntimeError("DOCUMENT_INVALID", `Imported ${label} produced invalid document content: ${validated.error}`)
  return { candidate: validated.state, assets, diagnostics, pageCount: 1 }
}

function buildCodeCandidate(fileName: string, bytes: Uint8Array): BuiltImportCandidate {
  const extension = extname(fileName).slice(1).toLowerCase()
  const language = EXTENSION_TO_LANGUAGE[extension]
  if (!language) throw new RuntimeError("INTERNAL", `No code language is registered for .${extension}.`)
  const source = decodeText(bytes)
  const content: NativeDocumentState["content"] = [{
    id: randomUUID(),
    type: "code_block",
    lang: language,
    children: source.split(/\r\n|\n|\r/).map((line) => ({ type: "code_line", children: [{ text: line }] })),
  } as NativeDocumentState["content"][number]]
  const validated = validateNativeDocumentState({ content, title: filenameTitle(fileName), publishing: {}, variables: [] })
  if (!validated.success) throw new RuntimeError("DOCUMENT_INVALID", `Imported code produced invalid document content: ${validated.error}`)
  return { candidate: validated.state, assets: [], diagnostics: [], pageCount: 1 }
}

function buildTextCandidate(fileName: string, bytes: Uint8Array): BuiltImportCandidate {
  const content: NativeDocumentState["content"] = [{ id: randomUUID(), type: "p", children: [{ text: decodeText(bytes) }] } as NativeDocumentState["content"][number]]
  const validated = validateNativeDocumentState({ content, title: filenameTitle(fileName), publishing: {}, variables: [] })
  if (!validated.success) throw new RuntimeError("DOCUMENT_INVALID", `Imported text produced invalid document content: ${validated.error}`)
  return { candidate: validated.state, assets: [], diagnostics: [], pageCount: 1 }
}

function buildNativeCandidate(bytes: Uint8Array): BuiltImportCandidate {
  let raw: unknown
  try {
    raw = JSON.parse(decodeText(bytes))
  } catch (error) {
    if (error instanceof RuntimeError) throw error
    throw new RuntimeError("INVALID_INPUT", "The native document file is not valid JSON.", { cause: error })
  }
  const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw new RuntimeError("DOCUMENT_INVALID", `The native document does not match V2${issue ? `: ${issue.message}` : "."}`)
  }
  const candidate: NativeDocumentState = {
    content: structuredClone(parsed.data.content),
    title: parsed.data.title,
    publishing: structuredClone(parsed.data.publishing),
    variables: structuredClone(parsed.data.variables),
  }
  const diagnostics: Diagnostic[] = []
  const assets = pushDataUrlAssets(candidate.content, diagnostics)
  return { candidate, assets, diagnostics, pageCount: 1 }
}

export function buildImportCandidate(
  format: ImportSourceFormat,
  fileName: string,
  bytes: Uint8Array,
  workerResult?: ImportWorkerResult,
): BuiltImportCandidate {
  switch (format) {
    case "docx":
      return buildHtmlCandidate(fileName, workerResult, "DOCX")
    case "pdf":
      if (!workerResult) throw new RuntimeError("INTERNAL", `${format.toUpperCase()} extraction returned no result.`)
      return buildFromWorkerResult(workerResult)
    case "markdown":
      return buildMarkdownCandidate(fileName, bytes)
    case "native":
      return buildNativeCandidate(bytes)
    case "html":
      return buildHtmlCandidate(fileName, workerResult)
    case "image":
      if (!workerResult) throw new RuntimeError("INTERNAL", "Image decoding returned no result.")
      return buildFromWorkerResult(workerResult)
    case "code":
      return buildCodeCandidate(fileName, bytes)
    case "text":
      return buildTextCandidate(fileName, bytes)
  }
}

export function defaultImportTitle(fileName: string): string {
  return filenameTitle(fileName)
}
