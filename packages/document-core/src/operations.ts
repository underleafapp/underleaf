import {
  CONTENT_SCHEMA,
  DOCUMENT_SNAPSHOT_DATA_SCHEMA,
  PUBLISHING_SCHEMA,
  VARIABLE_SCHEMA,
  type DocumentContent,
  type PublishingSettings,
  type VariableDefinition,
} from "./schema"

/** Native content and metadata state accepted by document operation tools. */
export interface NativeDocumentState {
  content: DocumentContent
  title: string
  publishing: PublishingSettings
  variables: VariableDefinition[]
}

export type NativeDocumentOperation =
  | { type: "insertNodes"; nodes: DocumentContent; beforeId?: string; afterId?: string }
  | { type: "replaceNode"; nodeId: string; node: DocumentContent[number] }
  | { type: "removeNodes"; nodeIds: string[] }
  | { type: "moveNodes"; nodeIds: string[]; beforeId?: string; afterId?: string }
  | { type: "setTitle"; title: string }
  | { type: "setPublishing"; publishing: PublishingSettings }
  | { type: "setVariables"; variables: VariableDefinition[] }

export type NativeDocumentOperationName = NativeDocumentOperation["type"]

export type NativeOperationResult =
  | { success: true; operation: NativeDocumentOperation }
  | { success: false; error: string }

export type NativeApplyResult =
  | { success: true; state: NativeDocumentState }
  | { success: false; error: string }

export type NativeBatchResult =
  | { success: true; state: NativeDocumentState; operations: NativeDocumentOperation[] }
  | { success: false; error: string; failedIndex?: number }

const MEDIA_NODE_TYPES = new Set(["img", "video", "audio", "file", "media_embed", "image"])
const OPERATION_KEYS: Record<NativeDocumentOperationName, readonly string[]> = {
  insertNodes: ["nodes", "beforeId", "afterId"],
  replaceNode: ["nodeId", "node"],
  removeNodes: ["nodeIds"],
  moveNodes: ["nodeIds", "beforeId", "afterId"],
  setTitle: ["title"],
  setPublishing: ["publishing"],
  setVariables: ["variables"],
}

function objectRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function normalizeNativeNode(node: unknown): unknown {
  const record = objectRecord(node)
  if (!record || typeof record.type !== "string" || !MEDIA_NODE_TYPES.has(record.type)) return node
  const caption = record.caption
  if (typeof caption === "string") {
    const trimmed = caption.trim()
    const { caption: _caption, ...rest } = record
    return trimmed ? { ...rest, caption: [{ text: trimmed }] } : rest
  }
  if (Array.isArray(caption) && caption.length === 0) {
    const { caption: _caption, ...rest } = record
    return rest
  }
  return node
}

function contentError(value: unknown): string | null {
  const parsed = CONTENT_SCHEMA.safeParse(value)
  return parsed.success ? null : parsed.error.issues[0]?.message ?? "Invalid Plate document content"
}

/** Validate all native content and metadata, including recursive stable IDs. */
export function validateNativeDocumentState(value: unknown):
  | { success: true; state: NativeDocumentState }
  | { success: false; error: string } {
  const parsed = DOCUMENT_SNAPSHOT_DATA_SCHEMA.safeParse(value)
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid V2 document state" }
  const keys = new Set<string>()
  for (const variable of parsed.data.variables) {
    if (keys.has(variable.key)) return { success: false, error: `Duplicate variable key: ${variable.key}` }
    keys.add(variable.key)
  }
  return { success: true, state: parsed.data }
}

function topLevelIds(content: DocumentContent): Set<string> {
  return new Set(content.map((node) => node.id))
}

function isDocumentEmpty(content: DocumentContent): boolean {
  if (content.length === 0) return true
  if (content.length !== 1 || content[0].type !== "p") return false
  const children = content[0].children
  const onlyChild = children[0]
  return children.length === 0 || (
    children.length === 1 && !!onlyChild && typeof onlyChild === "object" &&
    "text" in onlyChild && (onlyChild as { text?: unknown }).text === ""
  )
}

function stringIds(value: unknown): string[] | null {
  return Array.isArray(value) && value.every((id) => typeof id === "string" && id.length > 0)
    ? value
    : null
}

function operationAnchor(args: Record<string, unknown>): { beforeId?: string; afterId?: string } | null {
  if (args.beforeId !== undefined && (typeof args.beforeId !== "string" || args.beforeId.length === 0)) return null
  if (args.afterId !== undefined && (typeof args.afterId !== "string" || args.afterId.length === 0)) return null
  if (args.beforeId && args.afterId) return null
  return {
    ...(typeof args.beforeId === "string" ? { beforeId: args.beforeId } : {}),
    ...(typeof args.afterId === "string" ? { afterId: args.afterId } : {}),
  }
}

function anchorTarget(anchor: { beforeId?: string; afterId?: string }): string | undefined {
  return anchor.beforeId ?? anchor.afterId
}

function rejected(error: string): NativeOperationResult {
  return { success: false, error }
}

function operationName(name: string): name is NativeDocumentOperationName {
  return Object.hasOwn(OPERATION_KEYS, name)
}

/** Parse a native content/metadata operation without mutating its source state. */
export function generateNativeDocumentOperation(
  name: string,
  args: Record<string, unknown>,
  state: NativeDocumentState,
): NativeOperationResult {
  if (!operationName(name)) return rejected(`Unsupported document operation: ${name}`)

  switch (name) {
    case "insertNodes": {
      if (!Array.isArray(args.nodes) || args.nodes.length === 0) return rejected("insertNodes requires a non-empty nodes array")
      const normalized = args.nodes.map(normalizeNativeNode)
      const nodeError = normalized.map((node) => contentError([node])).find(Boolean)
      if (nodeError) return rejected(nodeError)
      const nodes = normalized as DocumentContent
      const ids = nodes.map((node) => node.id)
      const currentIds = topLevelIds(state.content)
      if (new Set(ids).size !== ids.length || ids.some((id) => currentIds.has(id))) {
        return rejected("insertNodes contains duplicate or already-used node IDs")
      }
      const anchor = operationAnchor(args)
      if (!anchor) return rejected("Choose one valid beforeId or afterId")
      const target = anchorTarget(anchor)
      if (target && !currentIds.has(target)) return rejected("Insertion target node was not found")
      return { success: true, operation: { type: "insertNodes", nodes, ...anchor } }
    }
    case "replaceNode": {
      const nodeId = typeof args.nodeId === "string" ? args.nodeId : ""
      if (!nodeId || !objectRecord(args.node) || (args.node as { id?: unknown }).id !== nodeId) {
        return rejected("Replacement node must retain nodeId")
      }
      const node = normalizeNativeNode(args.node)
      const nodeError = contentError([node])
      if (nodeError) return rejected(nodeError)
      if (!state.content.some((candidate) => candidate.id === nodeId)) return rejected("Replacement node was not found")
      return { success: true, operation: { type: "replaceNode", nodeId, node: node as DocumentContent[number] } }
    }
    case "removeNodes": {
      const nodeIds = stringIds(args.nodeIds)
      if (!nodeIds?.length) return rejected("removeNodes requires nodeIds")
      if (new Set(nodeIds).size !== nodeIds.length) return rejected("removeNodes contains duplicate node IDs")
      const currentIds = topLevelIds(state.content)
      if (nodeIds.some((id) => !currentIds.has(id))) return rejected("A node to remove was not found")
      return { success: true, operation: { type: "removeNodes", nodeIds: [...nodeIds] } }
    }
    case "moveNodes": {
      const nodeIds = stringIds(args.nodeIds)
      const anchor = operationAnchor(args)
      if (!nodeIds?.length || !anchor) return rejected("moveNodes requires nodeIds and one optional target")
      if (new Set(nodeIds).size !== nodeIds.length) return rejected("moveNodes contains duplicate node IDs")
      const ids = topLevelIds(state.content)
      if (nodeIds.some((id) => !ids.has(id)) || (anchor.beforeId && !ids.has(anchor.beforeId)) || (anchor.afterId && !ids.has(anchor.afterId))) {
        return rejected("A move node or target was not found")
      }
      const target = anchorTarget(anchor)
      if (target && nodeIds.includes(target)) return rejected("A move target cannot be moved at the same time")
      return { success: true, operation: { type: "moveNodes", nodeIds: [...nodeIds], ...anchor } }
    }
    case "setTitle":
      return typeof args.title === "string" && args.title.length <= 500
        ? { success: true, operation: { type: "setTitle", title: args.title } }
        : rejected("Title must be a string of at most 500 characters")
    case "setPublishing": {
      const parsed = PUBLISHING_SCHEMA.safeParse(args.publishing)
      if (!parsed.success) return rejected("Invalid publishing settings")
      return { success: true, operation: { type: "setPublishing", publishing: { ...state.publishing, ...parsed.data } } }
    }
    case "setVariables": {
      const parsed = VARIABLE_SCHEMA.array().safeParse(args.variables)
      if (!parsed.success) return rejected("variables must be an array of {key, value} objects")
      const keys = new Set<string>()
      for (const variable of parsed.data) {
        if (keys.has(variable.key)) return rejected("Variable keys must be unique")
        keys.add(variable.key)
      }
      return { success: true, operation: { type: "setVariables", variables: parsed.data } }
    }
  }
}

function insertionIndex(content: DocumentContent, anchor: { beforeId?: string; afterId?: string }): number | null {
  const target = anchorTarget(anchor)
  if (!target) return content.length
  const targetIndex = content.findIndex((node) => node.id === target)
  return targetIndex < 0 ? null : targetIndex + (anchor.afterId ? 1 : 0)
}

function insertAt(content: DocumentContent, nodes: DocumentContent, index: number): DocumentContent {
  return [...content.slice(0, index), ...nodes, ...content.slice(index)]
}

function applyContentOperation(content: DocumentContent, operation: Extract<NativeDocumentOperation, { type: "insertNodes" | "replaceNode" | "removeNodes" | "moveNodes" }>): DocumentContent | null {
  const currentIds = topLevelIds(content)
  switch (operation.type) {
    case "insertNodes": {
      const index = insertionIndex(content, operation)
      return index === null ? null : insertAt(content, operation.nodes, index)
    }
    case "replaceNode":
      return currentIds.has(operation.nodeId)
        ? content.map((node) => node.id === operation.nodeId ? operation.node : node)
        : null
    case "removeNodes": {
      if (operation.nodeIds.some((id) => !currentIds.has(id))) return null
      const removed = new Set(operation.nodeIds)
      return content.filter((node) => !removed.has(node.id))
    }
    case "moveNodes": {
      const movingIds = new Set(operation.nodeIds)
      const target = anchorTarget(operation)
      if (operation.nodeIds.some((id) => !currentIds.has(id)) || (target && (!currentIds.has(target) || movingIds.has(target)))) return null
      const moving = content.filter((node) => movingIds.has(node.id))
      const remaining = content.filter((node) => !movingIds.has(node.id))
      const index = insertionIndex(remaining, operation)
      return index === null ? null : insertAt(remaining, moving, index)
    }
  }
}

function nextDocumentState(state: NativeDocumentState, operation: NativeDocumentOperation): NativeDocumentState | null {
  switch (operation.type) {
    case "setTitle": return { ...state, title: operation.title }
    case "setPublishing": return { ...state, publishing: operation.publishing }
    case "setVariables": return { ...state, variables: operation.variables }
    default: {
      const content = applyContentOperation(state.content, operation)
      return content ? { ...state, content } : null
    }
  }
}

/** Apply one operation through the canonical V2 validation boundary. */
export function applyNativeDocumentOperation(
  state: NativeDocumentState,
  operation: NativeDocumentOperation,
): NativeApplyResult {
  const next = nextDocumentState(state, operation)
  if (!next) return { success: false, error: "Operation target was not found" }
  const validated = validateNativeDocumentState(next)
  return validated.success ? { success: true, state: validated.state } : { success: false, error: validated.error }
}

/**
 * Validate and apply every operation against a private working state. A failed
 * operation returns no state, so callers can commit the returned batch once.
 */
export function applyNativeDocumentOperations(
  state: NativeDocumentState,
  operations: readonly { name: string; args: Record<string, unknown> }[],
): NativeBatchResult {
  const initial = validateNativeDocumentState(state)
  if (!initial.success) return { success: false, error: initial.error }
  let working = initial.state
  const parsedOperations: NativeDocumentOperation[] = []
  for (let index = 0; index < operations.length; index += 1) {
    const input = operations[index]
    const generated = generateNativeDocumentOperation(input.name, input.args, working)
    if (!generated.success) return { success: false, error: generated.error, failedIndex: index }
    const applied = applyNativeDocumentOperation(working, generated.operation)
    if (!applied.success) return { success: false, error: applied.error, failedIndex: index }
    working = applied.state
    parsedOperations.push(generated.operation)
  }
  return { success: true, state: working, operations: parsedOperations }
}

export function isNativeDocumentEmpty(content: DocumentContent): boolean {
  return isDocumentEmpty(content)
}
