import { validateNativeDocumentState } from "@underleaf/document-core/operations"
import type { DocumentContent, PublishingSettings, VariableDefinition } from "@underleaf/document-core/schema"
import type {
  ChangeSummary,
  DocumentToolRead,
  MetadataChangeSummary,
  NodeChangeDetail,
  ToolDocumentSnapshot,
} from "./types"

export class DocumentToolError extends Error {
  constructor(readonly code: string, message: string) {
    super(message)
    this.name = "DocumentToolError"
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

export function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key))
}

/** Stable JSON for operation de-duplication and exact snapshot comparisons. */
export function canonicalJson(value: unknown, options: { strict?: boolean; maxNodes?: number } = {}): string {
  const seen = new Set<object>()
  const strict = options.strict ?? false
  let visited = 0
  const serialize = (current: unknown, depth: number): string => {
    visited += 1
    if (visited > (options.maxNodes ?? 150_000) || depth > 120) throw new Error("JSON value exceeds safety bounds")
    if (current === null) return "null"
    if (typeof current === "string" || typeof current === "boolean") return JSON.stringify(current)
    if (typeof current === "number") {
      if (!Number.isFinite(current)) {
        if (strict) throw new Error("Non-finite number is not valid JSON")
        return "null"
      }
      return JSON.stringify(current)
    }
    if (typeof current === "undefined") {
      if (strict) throw new Error("Undefined is not valid in an operation payload")
      return "null"
    }
    if (typeof current !== "object") throw new Error("Unsupported value in JSON payload")
    if (seen.has(current)) throw new Error("Cyclic JSON payload")
    seen.add(current)
    let result: string
    if (Array.isArray(current)) {
      result = `[${current.map((entry) => serialize(entry, depth + 1)).join(",")}]`
    } else {
      if (!isRecord(current)) throw new Error("Only plain JSON objects are supported")
      const fields = Object.keys(current).sort().flatMap((key) => {
        const entry = current[key]
        if (entry === undefined && !strict) return []
        return [`${JSON.stringify(key)}:${serialize(entry, depth + 1)}`]
      })
      result = `{${fields.join(",")}}`
    }
    seen.delete(current)
    return result
  }
  return serialize(value, 0)
}

export function cloneJson<T>(value: T): T {
  return JSON.parse(canonicalJson(value)) as T
}

export function snapshotKey(snapshot: ToolDocumentSnapshot): string {
  return canonicalJson(snapshot)
}

export function readLiveDocument(read: () => DocumentToolRead): DocumentToolRead {
  let value: DocumentToolRead
  try {
    value = read()
  } catch (error) {
    throw new DocumentToolError("DOCUMENT_UNAVAILABLE", error instanceof Error ? error.message : "The open document is unavailable")
  }
  if (!value || typeof value.documentId !== "string" || value.documentId.length === 0 || value.documentId.length > 500) {
    throw new DocumentToolError("DOCUMENT_UNAVAILABLE", "No loaded document is available")
  }
  if (typeof value.revision !== "string" || value.revision.length === 0 || value.revision.length > 1_000) {
    throw new DocumentToolError("INVALID_REVISION", "The open document did not provide a valid revision")
  }
  if (typeof value.writable !== "boolean") throw new DocumentToolError("INVALID_LIVE_DOCUMENT", "The open document did not provide a writable state")
  const validated = validateNativeDocumentState(value.snapshot)
  if (!validated.success) throw new DocumentToolError("INVALID_LIVE_DOCUMENT", validated.error)
  return {
    documentId: value.documentId,
    revision: value.revision,
    snapshot: cloneJson(validated.state),
    writable: value.writable,
  }
}

function textPreview(node: unknown, limit: number): string {
  const parts: string[] = []
  const pending = [node]
  let visited = 0
  let textLength = 0
  while (pending.length && visited < 500 && textLength < limit) {
    const current = pending.pop()
    visited += 1
    if (!current || typeof current !== "object") continue
    const record = current as Record<string, unknown>
    if (typeof record.text === "string") {
      const part = record.text.slice(0, limit - textLength)
      parts.push(part)
      textLength += part.length
    }
    if (Array.isArray(record.children)) {
      for (let index = record.children.length - 1; index >= 0; index -= 1) pending.push(record.children[index])
    }
  }
  return parts.join(" ").replace(/\s+/g, " ").trim().slice(0, limit)
}

export function buildDocumentManifest(content: DocumentContent, maxNodes = 80, previewChars = 100): { text: string; truncated: boolean } {
  const lines = content.slice(0, maxNodes).map((node, index) => {
    const preview = textPreview(node, previewChars)
    const id = node.id.slice(0, 160)
    const type = node.type.slice(0, 40)
    return `${index + 1}. ${id}${id !== node.id ? "…" : ""} | ${type} | children=${node.children.length}${preview ? ` | ${preview}` : ""}`
  })
  const truncated = content.length > maxNodes || content.slice(0, maxNodes).some((node) => node.id.length > 160)
  if (truncated) lines.push(`… ${content.length - maxNodes} more top-level nodes`)
  return { text: `nodes=${content.length}\n${lines.join("\n")}`, truncated }
}

interface BoundedMetadata {
  publishing: PublishingSettings
  variables: VariableDefinition[]
  publishingTruncated: boolean
  variablesTruncated: boolean
}

function boundedJsonValue(value: unknown, maxBytes: number, depth = 0): { value: unknown; truncated: boolean } {
  if (value === null || typeof value === "boolean" || typeof value === "number") {
    return { value, truncated: false }
  }
  if (typeof value === "string") {
    const limited = value.slice(0, Math.min(500, Math.floor(maxBytes / 4)))
    return { value: limited, truncated: limited.length < value.length }
  }
  if (depth >= 5) return { value: "[nested value omitted]", truncated: true }

  const result: unknown[] | Record<string, unknown> = Array.isArray(value) ? [] : Object.create(null) as Record<string, unknown>
  let bytes = Array.isArray(value) ? 2 : 2
  let truncated = false
  const entries = Array.isArray(value)
    ? value.slice(0, 20).map((entry, index) => [String(index), entry] as const)
    : isRecord(value)
      ? Object.keys(value).sort().slice(0, 20).map((key) => [key, value[key]] as const)
      : []
  if (Array.isArray(value) && value.length > entries.length) truncated = true
  if (isRecord(value) && Object.keys(value).length > entries.length) truncated = true

  for (const [rawKey, entry] of entries) {
    const key = Array.isArray(value) ? rawKey : rawKey.slice(0, 80)
    if (key !== rawKey) truncated = true
    const keyBytes = Array.isArray(value) ? 0 : new TextEncoder().encode(JSON.stringify(key)).byteLength + 1
    const remaining = maxBytes - bytes - keyBytes - 2
    if (remaining < 16) { truncated = true; break }
    const child = boundedJsonValue(entry, Math.min(1_000, remaining), depth + 1)
    const serialized = canonicalJson(child.value)
    const childBytes = new TextEncoder().encode(serialized).byteLength + (Array.isArray(value) ? 1 : keyBytes + 1)
    if (bytes + childBytes > maxBytes) { truncated = true; break }
    if (Array.isArray(result)) result.push(child.value)
    else result[key] = child.value
    bytes += childBytes
    truncated ||= child.truncated
  }
  return { value: result, truncated }
}

function boundedRecord(value: Record<string, unknown>, maxBytes: number): { value: Record<string, unknown>; truncated: boolean } {
  const result: Record<string, unknown> = Object.create(null) as Record<string, unknown>
  let bytes = 2
  let truncated = false
  const encoder = new TextEncoder()
  for (const key of Object.keys(value).sort()) {
    if (key.length > 200) {
      truncated = true
      continue
    }
    const keyBytes = encoder.encode(JSON.stringify(key)).byteLength
    const bounded = boundedJsonValue(value[key], Math.max(16, maxBytes - bytes - keyBytes - 2))
    let serialized: string
    try { serialized = canonicalJson(bounded.value) } catch { truncated = true; continue }
    const entryBytes = keyBytes + encoder.encode(serialized).byteLength + 2
    if (bytes + entryBytes > maxBytes) {
      truncated = true
      continue
    }
    result[key] = bounded.value
    bytes += entryBytes
    truncated ||= bounded.truncated
  }
  return { value: result, truncated }
}

export function boundedMetadata(snapshot: ToolDocumentSnapshot, budgetBytes = 12_000): BoundedMetadata {
  const encoder = new TextEncoder()
  const limitedPublishing = boundedRecord(snapshot.publishing, Math.min(4_000, budgetBytes / 2))
  const publishing = limitedPublishing.value as PublishingSettings
  let remaining = budgetBytes - encoder.encode(canonicalJson(publishing)).byteLength

  const variables: VariableDefinition[] = []
  let variablesTruncated = false
  for (const variable of snapshot.variables) {
    const preview = { key: variable.key.slice(0, 200), value: variable.value.slice(0, 400) }
    const size = encoder.encode(canonicalJson(preview)).byteLength + 2
    if (remaining - size < 0 || variables.length >= 100) {
      variablesTruncated = true
      break
    }
    if (preview.key !== variable.key || preview.value !== variable.value) variablesTruncated = true
    variables.push(preview)
    remaining -= size
  }
  if (variables.length < snapshot.variables.length) variablesTruncated = true
  return { publishing, variables, publishingTruncated: limitedPublishing.truncated, variablesTruncated }
}

function nodeDescription(node: DocumentContent[number] | undefined): { type: string; preview: string } | undefined {
  if (!node) return undefined
  return { type: node.type, preview: textPreview(node, 240) }
}

function boundedPublishing(value: PublishingSettings): { value: Record<string, unknown>; truncated: boolean } {
  return boundedRecord(value, 2_000)
}

function boundedVariables(value: VariableDefinition[]): { value: VariableDefinition[]; truncated: boolean } {
  const selected = value.slice(0, 10).map(({ key, value: text }) => ({ key: key.slice(0, 120), value: text.slice(0, 240) }))
  const truncated = selected.length !== value.length || selected.some((variable, index) => variable.key !== value[index]?.key || variable.value !== value[index]?.value)
  return { value: selected, truncated }
}

function metadataChanges(before: ToolDocumentSnapshot, after: ToolDocumentSnapshot): MetadataChangeSummary | undefined {
  const result: MetadataChangeSummary = {}
  if (before.title !== after.title) result.title = { before: before.title, after: after.title }
  if (canonicalJson(before.publishing) !== canonicalJson(after.publishing)) {
    const left = boundedPublishing(before.publishing)
    const right = boundedPublishing(after.publishing)
    result.publishing = { before: left.value, after: right.value, truncated: left.truncated || right.truncated }
  }
  if (canonicalJson(before.variables) !== canonicalJson(after.variables)) {
    const left = boundedVariables(before.variables)
    const right = boundedVariables(after.variables)
    result.variables = {
      beforeCount: before.variables.length,
      afterCount: after.variables.length,
      before: left.value,
      after: right.value,
      truncated: left.truncated || right.truncated,
    }
  }
  return Object.keys(result).length > 0 ? result : undefined
}

export function summarizeChanges(before: ToolDocumentSnapshot, after: ToolDocumentSnapshot): ChangeSummary {
  const beforeById = new Map(before.content.map((node, index) => [node.id, { node, index }] as const))
  const afterById = new Map(after.content.map((node, index) => [node.id, { node, index }] as const))
  const ids: string[] = []
  let changedCount = 0
  let identifiersTruncated = false
  const details: NodeChangeDetail[] = []

  const add = (id: string, detail: NodeChangeDetail) => {
    changedCount += 1
    identifiersTruncated ||= id.length > 200
    if (ids.length < 200) ids.push(id.slice(0, 200))
    if (details.length < 20) details.push({ ...detail, id: detail.id.slice(0, 200) })
  }
  after.content.forEach((node, index) => {
    const previous = beforeById.get(node.id)
    if (!previous) {
      add(node.id, { id: node.id, kind: "added", after: nodeDescription(node) })
      return
    }
    if (canonicalJson(previous.node) !== canonicalJson(node)) {
      add(node.id, { id: node.id, kind: "modified", before: nodeDescription(previous.node), after: nodeDescription(node) })
    } else if (previous.index !== index) {
      add(node.id, { id: node.id, kind: "moved", before: nodeDescription(previous.node), after: nodeDescription(node) })
    }
  })
  before.content.forEach((node) => {
    if (!afterById.has(node.id)) add(node.id, { id: node.id, kind: "removed", before: nodeDescription(node) })
  })

  const metadata = metadataChanges(before, after)
  return {
    beforeNodeCount: before.content.length,
    afterNodeCount: after.content.length,
    changedNodeIds: ids,
    details,
    metadataChanged: metadata !== undefined,
    ...(metadata ? { metadata } : {}),
    ...(identifiersTruncated || changedCount > 200 || changedCount > details.length ? { truncated: true } : {}),
  }
}

export function boundedNodeSelection(
  content: DocumentContent,
  args: Record<string, unknown>,
  maxNodes: number,
  maxBytes: number,
): { nodes: DocumentContent; truncated: boolean } {
  const ids = args.ids as string[] | undefined
  const offset = (args.offset as number | undefined) ?? 0
  const requestedLimit = (args.limit as number | undefined) ?? maxNodes
  const limit = Math.min(requestedLimit, maxNodes)
  const candidates = ids?.length
    ? content.filter((node) => ids.includes(node.id)).slice(0, limit)
    : content.slice(offset, offset + limit)
  const result: DocumentContent = []
  let bytes = 2
  let truncated = false
  const encoder = new TextEncoder()
  for (const node of candidates) {
    const nodeBytes = encoder.encode(canonicalJson(node)).byteLength + 1
    if (nodeBytes + 2 > maxBytes) throw new DocumentToolError("NODE_TOO_LARGE", `Node ${node.id.slice(0, 100)} exceeds the bounded read response size`)
    if (bytes + nodeBytes > maxBytes) {
      truncated = true
      break
    }
    result.push(cloneJson(node))
    bytes += nodeBytes
  }
  if (result.length < candidates.length) truncated = true
  return { nodes: result, truncated }
}
