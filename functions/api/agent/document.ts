import { documentContentSchema, publishingSchema, variableSchema } from "../utils/document-validation"
import { MAX_DOC_NODES, MAX_NODE_DATA, serializedSize } from "../utils/limits"
import type { DocumentContent, PublishingSettings, VariableDefinition } from "./types"

export interface AgentDocumentState {
  content: DocumentContent
  title: string
  publishing: PublishingSettings
  variables: VariableDefinition[]
}

export function validateAgentContent(value: unknown): { success: true; data: DocumentContent } | { success: false; message: string } {
  if (!Array.isArray(value) || value.length > MAX_DOC_NODES) {
    return { success: false, message: `Document content must contain at most ${MAX_DOC_NODES} top-level nodes` }
  }
  const parsed = documentContentSchema.safeParse(value)
  if (!parsed.success) return { success: false, message: parsed.error.issues[0]?.message ?? "Invalid Plate document content" }
  if (parsed.data.some((node) => serializedSize(node) > MAX_NODE_DATA)) {
    return { success: false, message: `Each document node must be at most ${MAX_NODE_DATA} bytes` }
  }
  return { success: true, data: parsed.data }
}

export function validateAgentState(state: {
  content: unknown
  title: unknown
  publishing: unknown
  variables: unknown
}): { success: true; data: AgentDocumentState } | { success: false; message: string } {
  const content = validateAgentContent(state.content)
  if (!content.success) return content
  if (typeof state.title !== "string" || state.title.length > 500) {
    return { success: false, message: "Document title must be a string of at most 500 characters" }
  }
  const publishing = publishingSchema.safeParse(state.publishing)
  if (!publishing.success) return { success: false, message: "Invalid publishing settings" }
  const variables = Array.isArray(state.variables) ? variableSchema.array().safeParse(state.variables) : null
  if (!variables?.success) return { success: false, message: "Invalid document variables" }
  const keys = new Set<string>()
  for (const variable of variables.data) {
    if (keys.has(variable.key)) return { success: false, message: `Duplicate variable key: ${variable.key}` }
    keys.add(variable.key)
  }
  return { success: true, data: { content: content.data, title: state.title, publishing: publishing.data, variables: variables.data } }
}

function canonicalStringify(val: unknown): string {
  if (val === null || typeof val !== "object") {
    return JSON.stringify(val)
  }
  if (Array.isArray(val)) {
    return `[${val.map(canonicalStringify).join(",")}]`
  }
  const keys = Object.keys(val as Record<string, unknown>).sort()
  const entries: string[] = []
  for (const k of keys) {
    const v = (val as Record<string, unknown>)[k]
    if (v !== undefined) {
      entries.push(`${JSON.stringify(k)}:${canonicalStringify(v)}`)
    }
  }
  return `{${entries.join(",")}}`
}

/** Deterministic, non-cryptographic digest used to detect stale client turns. */
export function computeAgentDocumentDigest(state: AgentDocumentState): string {
  const serialized = canonicalStringify(state)
  let hash = 2166136261
  for (let index = 0; index < serialized.length; index++) {
    hash ^= serialized.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, "0")
}

