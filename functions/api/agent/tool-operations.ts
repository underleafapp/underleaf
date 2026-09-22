import { publishingSchema, variableSchema } from "../utils/document-validation"
import { createAgentTemplate } from "./templates"
import { validateAgentContent, validateAgentState } from "./document"
import type { DocumentContent, PublishingSettings, Session, VariableDefinition } from "./types"

export type ToolDocumentState = Pick<Session, "content" | "title" | "publishing" | "variables">

export type DocumentOperation =
  | { type: "insertNodes"; nodes: DocumentContent; beforeId?: string; afterId?: string }
  | { type: "replaceNode"; nodeId: string; node: DocumentContent[number] }
  | { type: "removeNodes"; nodeIds: string[] }
  | { type: "moveNodes"; nodeIds: string[]; beforeId?: string; afterId?: string }
  | { type: "setTitle"; title: string }
  | { type: "setPublishing"; publishing: PublishingSettings }
  | { type: "setVariables"; variables: VariableDefinition[] }
  | { type: "selectTemplate"; templateId: string; nodes: DocumentContent; publishing: PublishingSettings }

export type ToolOperationResult =
  | { success: true; operation: DocumentOperation }
  | { success: false; error: string }

export type AppliedToolOperationResult =
  | { success: true; state: ToolDocumentState }
  | { success: false; error: string }

export interface ToolAuthorizationPolicy {
  allowDocumentMutation?: boolean
}

const MEDIA_NODE_TYPES = new Set(["img", "video", "audio", "file", "media_embed", "image"])

function topLevelIds(content: DocumentContent): Set<string> {
  return new Set(content.map((node) => node.id))
}

function objectRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function normalizeAgentNode(node: unknown): unknown {
  const record = objectRecord(node)
  if (!record) return node
  if (typeof record.type === "string" && MEDIA_NODE_TYPES.has(record.type)) {
    const rawCaption = record.caption
    if (typeof rawCaption === "string") {
      const trimmed = rawCaption.trim()
      const { caption: _, ...rest } = record
      return trimmed.length > 0 ? { ...rest, caption: [{ text: trimmed }] } : rest
    }
    if (Array.isArray(rawCaption) && rawCaption.length === 0) {
      const { caption: _, ...rest } = record
      return rest
    }
  }
  return node
}

function validateNode(node: unknown): string | null {
  const result = validateAgentContent([node])
  return result.success ? null : result.message
}

function isDocumentEmpty(content: DocumentContent): boolean {
  if (content.length === 0) return true
  if (content.length !== 1) return false
  const first = content[0]
  if (first.type !== "p") return false
  const children = first.children
  const onlyChild = children[0]
  return children.length === 0 || (
    children.length === 1
    && !!onlyChild
    && typeof onlyChild === "object"
    && "text" in onlyChild
    && (onlyChild as { text?: unknown }).text === ""
  )
}

function stringIds(value: unknown): string[] | null {
  return Array.isArray(value) && value.every((id) => typeof id === "string" && id.length > 0)
    ? value
    : null
}

function operationAnchor(args: Record<string, unknown>): { beforeId?: string; afterId?: string } {
  const beforeId = typeof args.beforeId === "string" && args.beforeId ? args.beforeId : undefined
  const afterId = typeof args.afterId === "string" && args.afterId ? args.afterId : undefined
  return { ...(beforeId ? { beforeId } : {}), ...(afterId ? { afterId } : {}) }
}

function anchorTarget(anchor: { beforeId?: string; afterId?: string }): string | undefined {
  return anchor.beforeId ?? anchor.afterId
}

function hasDuplicateIds(ids: readonly string[]): boolean {
  return new Set(ids).size !== ids.length
}

function rejected(error: string): ToolOperationResult {
  return { success: false, error }
}

function mutationDenied(policy: ToolAuthorizationPolicy): ToolOperationResult | null {
  return policy.allowDocumentMutation === false
    ? rejected("Document mutation is not authorized for this tool execution")
    : null
}

/**
 * Validate arguments and generate a persistence-neutral operation. This never
 * mutates the session and is safe to run in Worker tests without R2/D1.
 */
export function generateDocumentOperation(
  name: string,
  args: Record<string, unknown>,
  state: ToolDocumentState,
  policy: ToolAuthorizationPolicy = {},
): ToolOperationResult {
  const denied = mutationDenied(policy)
  if (denied) return denied

  switch (name) {
    case "insertNodes": {
      const rawNodes = args.nodes
      if (!Array.isArray(rawNodes) || rawNodes.length === 0) return rejected("insertNodes requires a non-empty nodes array")
      const normalized = rawNodes.map(normalizeAgentNode)
      const nodeError = normalized.map(validateNode).find(Boolean)
      if (nodeError) return rejected(nodeError)
      const nodes = normalized as DocumentContent
      const ids = nodes.map((node) => node.id)
      const currentIds = topLevelIds(state.content)
      if (hasDuplicateIds(ids) || ids.some((id) => currentIds.has(id))) {
        return rejected("insertNodes contains duplicate or already-used node IDs")
      }
      const { beforeId, afterId } = operationAnchor(args)
      if (beforeId && afterId) return rejected("Choose beforeId or afterId, not both")
      if ((beforeId || afterId) && !currentIds.has(beforeId ?? afterId!)) return rejected("Insertion target node was not found")
      return {
        success: true,
        operation: { type: "insertNodes", nodes, ...(beforeId ? { beforeId } : {}), ...(afterId ? { afterId } : {}) },
      }
    }
    case "replaceNode": {
      const nodeId = typeof args.nodeId === "string" ? args.nodeId : ""
      const rawNode = args.node
      if (!nodeId || !rawNode || typeof rawNode !== "object" || (rawNode as { id?: unknown }).id !== nodeId) {
        return rejected("Replacement node must retain nodeId")
      }
      const node = normalizeAgentNode(rawNode)
      const nodeError = validateNode(node)
      if (nodeError) return rejected(nodeError)
      if (!state.content.some((candidate) => candidate.id === nodeId)) return rejected("Replacement node was not found")
      return { success: true, operation: { type: "replaceNode", nodeId, node: node as DocumentContent[number] } }
    }
    case "removeNodes": {
      const nodeIds = stringIds(args.nodeIds)
      if (!nodeIds?.length) return rejected("removeNodes requires nodeIds")
      if (hasDuplicateIds(nodeIds)) return rejected("removeNodes contains duplicate node IDs")
      const currentIds = topLevelIds(state.content)
      if (nodeIds.some((id) => !currentIds.has(id))) return rejected("A node to remove was not found")
      return { success: true, operation: { type: "removeNodes", nodeIds: [...nodeIds] } }
    }
    case "moveNodes": {
      const nodeIds = stringIds(args.nodeIds)
      const { beforeId, afterId } = operationAnchor(args)
      if (!nodeIds?.length || (beforeId && afterId)) return rejected("moveNodes requires nodeIds and one optional target")
      if (hasDuplicateIds(nodeIds)) return rejected("moveNodes contains duplicate node IDs")
      const ids = topLevelIds(state.content)
      if (nodeIds.some((id) => !ids.has(id)) || (beforeId && !ids.has(beforeId)) || (afterId && !ids.has(afterId))) {
        return rejected("A move node or target was not found")
      }
      if ((beforeId && nodeIds.includes(beforeId)) || (afterId && nodeIds.includes(afterId))) {
        return rejected("A move target cannot be moved at the same time")
      }
      return { success: true, operation: { type: "moveNodes", nodeIds: [...nodeIds], ...(beforeId ? { beforeId } : {}), ...(afterId ? { afterId } : {}) } }
    }
    case "setTitle": {
      if (typeof args.title !== "string" || args.title.length > 500) return rejected("Title must be a string of at most 500 characters")
      return { success: true, operation: { type: "setTitle", title: args.title } }
    }
    case "setPublishing": {
      const publishing = args.publishing
      if (!publishing || typeof publishing !== "object" || Array.isArray(publishing)) return rejected("publishing must be an object")
      const parsed = publishingSchema.safeParse(publishing)
      if (!parsed.success) return rejected("Invalid publishing settings")
      const nextPublishing = { ...state.publishing, ...parsed.data }
      return { success: true, operation: { type: "setPublishing", publishing: nextPublishing } }
    }
    case "setVariables": {
      const parsed = variableSchema.array().safeParse(args.variables)
      if (!parsed.success) return rejected("variables must be an array of {key, value} objects")
      const keys = new Set<string>()
      for (const variable of parsed.data) {
        if (keys.has(variable.key)) return rejected("Variable keys must be unique")
        keys.add(variable.key)
      }
      return { success: true, operation: { type: "setVariables", variables: parsed.data } }
    }
    case "selectTemplate": {
      const templateId = typeof args.templateId === "string" ? args.templateId : ""
      if (!isDocumentEmpty(state.content)) return rejected("Templates can only be applied to an empty document")
      const template = createAgentTemplate(templateId)
      if (!template) return rejected("Unknown native template")
      return {
        success: true,
        operation: { type: "selectTemplate", templateId: template.id, nodes: template.content, publishing: template.publishing },
      }
    }
    default:
      return rejected(`Unsupported document operation: ${name}`)
  }
}

type ContentOperation = Extract<DocumentOperation, {
  type: "insertNodes" | "replaceNode" | "removeNodes" | "moveNodes"
}>

function insertionIndex(
  content: DocumentContent,
  anchor: { beforeId?: string; afterId?: string },
): number | null {
  const target = anchorTarget(anchor)
  if (!target) return content.length
  const targetIndex = content.findIndex((node) => node.id === target)
  return targetIndex < 0 ? null : targetIndex + (anchor.afterId ? 1 : 0)
}

function insertAt(content: DocumentContent, nodes: DocumentContent, index: number): DocumentContent {
  return [...content.slice(0, index), ...nodes, ...content.slice(index)]
}

function applyContentOperation(content: DocumentContent, operation: ContentOperation): DocumentContent | null {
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
      if (
        operation.nodeIds.some((id) => !currentIds.has(id))
        || (target && (!currentIds.has(target) || movingIds.has(target)))
      ) return null
      const moving = content.filter((node) => movingIds.has(node.id))
      const remaining = content.filter((node) => !movingIds.has(node.id))
      const index = insertionIndex(remaining, operation)
      return index === null ? null : insertAt(remaining, moving, index)
    }
  }
}

function nextDocumentState(state: ToolDocumentState, operation: DocumentOperation): ToolDocumentState | null {
  if (operation.type === "selectTemplate") {
    return { ...state, content: operation.nodes, publishing: operation.publishing }
  }
  if (operation.type === "setTitle") return { ...state, title: operation.title }
  if (operation.type === "setPublishing") return { ...state, publishing: operation.publishing }
  if (operation.type === "setVariables") return { ...state, variables: operation.variables }
  const content = applyContentOperation(state.content, operation)
  return content ? { ...state, content } : null
}

/** Apply a previously validated operation as one atomic in-memory transaction. */
export function applyDocumentOperation(
  state: ToolDocumentState,
  operation: DocumentOperation,
): AppliedToolOperationResult {
  const nextState = nextDocumentState(state, operation)
  if (!nextState) return { success: false, error: "Operation target was not found" }
  const validated = validateAgentState(nextState)
  return validated.success
    ? { success: true, state: validated.data }
    : { success: false, error: validated.message }
}
