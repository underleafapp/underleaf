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

function topLevelIds(content: DocumentContent): Set<string> {
  return new Set(content.map((node) => node.id))
}

function normalizeAgentNode(node: unknown): unknown {
  if (!node || typeof node !== "object" || Array.isArray(node)) return node
  const record = node as Record<string, unknown>
  const type = record.type
  if (type === "img" || type === "video" || type === "audio" || type === "file" || type === "media_embed" || type === "image") {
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
  const children = first.children as unknown[]
  const onlyChild = children[0]
  return children.length === 0 || (
    children.length === 1
    && !!onlyChild
    && typeof onlyChild === "object"
    && "text" in onlyChild
    && (onlyChild as { text?: unknown }).text === ""
  )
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
      if (new Set(ids).size !== ids.length || ids.some((id) => currentIds.has(id))) {
        return rejected("insertNodes contains duplicate or already-used node IDs")
      }
      const beforeId = typeof args.beforeId === "string" ? args.beforeId : undefined
      const afterId = typeof args.afterId === "string" ? args.afterId : undefined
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
      const nodeIds = Array.isArray(args.nodeIds) ? args.nodeIds.filter((id): id is string => typeof id === "string") : []
      if (nodeIds.length === 0) return rejected("removeNodes requires nodeIds")
      if (new Set(nodeIds).size !== nodeIds.length) return rejected("removeNodes contains duplicate node IDs")
      const currentIds = topLevelIds(state.content)
      if (nodeIds.some((id) => !currentIds.has(id))) return rejected("A node to remove was not found")
      return { success: true, operation: { type: "removeNodes", nodeIds: [...nodeIds] } }
    }
    case "moveNodes": {
      const nodeIds = Array.isArray(args.nodeIds) ? args.nodeIds.filter((id): id is string => typeof id === "string") : []
      const beforeId = typeof args.beforeId === "string" ? args.beforeId : undefined
      const afterId = typeof args.afterId === "string" ? args.afterId : undefined
      if (!nodeIds.length || (beforeId && afterId)) return rejected("moveNodes requires nodeIds and one optional target")
      if (new Set(nodeIds).size !== nodeIds.length) return rejected("moveNodes contains duplicate node IDs")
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

/** Apply a previously validated operation as one atomic in-memory transaction. */
export function applyDocumentOperation(
  state: ToolDocumentState,
  operation: DocumentOperation,
): AppliedToolOperationResult {
  const currentIds = topLevelIds(state.content)
  if (operation.type === "replaceNode" && !currentIds.has(operation.nodeId)) {
    return { success: false, error: "Replacement node was not found" }
  }
  if (operation.type === "removeNodes" && operation.nodeIds.some((id) => !currentIds.has(id))) {
    return { success: false, error: "A node to remove was not found" }
  }
  if (operation.type === "moveNodes") {
    const target = operation.beforeId ?? operation.afterId
    if (operation.nodeIds.some((id) => !currentIds.has(id)) || (target && (!currentIds.has(target) || operation.nodeIds.includes(target)))) {
      return { success: false, error: "A move node or target was not found" }
    }
  }
  const nextContent = operation.type === "insertNodes"
    ? (() => {
        const target = operation.beforeId ?? operation.afterId
        const targetIndex = target ? state.content.findIndex((node) => node.id === target) : -1
        if (target && targetIndex < 0) return null
        const index = target ? targetIndex + (operation.afterId ? 1 : 0) : state.content.length
        return [...state.content.slice(0, index), ...operation.nodes, ...state.content.slice(index)]
      })()
    : operation.type === "replaceNode"
      ? state.content.map((node) => node.id === operation.nodeId ? operation.node : node)
      : operation.type === "removeNodes"
        ? state.content.filter((node) => !operation.nodeIds.includes(node.id))
        : operation.type === "moveNodes"
          ? (() => {
              const moving = state.content.filter((node) => operation.nodeIds.includes(node.id))
              const remaining = state.content.filter((node) => !operation.nodeIds.includes(node.id))
              const target = operation.beforeId ?? operation.afterId
              const targetIndex = target ? remaining.findIndex((node) => node.id === target) : -1
              if (target && targetIndex < 0) return null
              const index = target ? targetIndex + (operation.afterId ? 1 : 0) : remaining.length
              return [...remaining.slice(0, index), ...moving, ...remaining.slice(index)]
            })()
          : state.content

  if (!nextContent) return { success: false, error: "Operation target was not found" }
  const nextState: ToolDocumentState = {
    content: operation.type === "selectTemplate" ? operation.nodes : nextContent,
    title: operation.type === "setTitle" ? operation.title : state.title,
    publishing: operation.type === "setPublishing"
      ? operation.publishing
      : operation.type === "selectTemplate" ? operation.publishing : state.publishing,
    variables: operation.type === "setVariables" ? operation.variables : state.variables,
  }
  const validated = validateAgentState(nextState)
  if (!validated.success) return { success: false, error: validated.message }
  return { success: true, state: validated.data }
}
