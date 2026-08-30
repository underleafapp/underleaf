import { documentContentSchema, publishingSchema } from "../utils/document-validation"
import type { Session, DocumentContent, PublishingSettings } from "./types"

type Operation = Record<string, unknown>

const nodeSchema = {
  type: "object",
  properties: { id: { type: "string" }, type: { type: "string" }, children: { type: "array" } },
  required: ["id", "type", "children"],
  additionalProperties: true,
}

export const TOOL_DEFINITIONS = [
  { name: "readDocument", description: "Read the current Plate document or selected top-level nodes by stable ID.", parameters: { type: "object", properties: { ids: { type: "array", items: { type: "string" } } } } },
  { name: "insertNodes", description: "Insert one or more complete Plate nodes before or after a top-level node, or append them.", parameters: { type: "object", properties: { nodes: { type: "array", items: nodeSchema }, beforeId: { type: "string" }, afterId: { type: "string" } }, required: ["nodes"] } },
  { name: "replaceNode", description: "Replace one complete top-level Plate node by stable ID. The replacement must retain that node ID.", parameters: { type: "object", properties: { nodeId: { type: "string" }, node: nodeSchema }, required: ["nodeId", "node"] } },
  { name: "removeNodes", description: "Remove top-level Plate nodes by stable ID.", parameters: { type: "object", properties: { nodeIds: { type: "array", items: { type: "string" } } }, required: ["nodeIds"] } },
  { name: "moveNodes", description: "Move top-level Plate nodes before or after another top-level node.", parameters: { type: "object", properties: { nodeIds: { type: "array", items: { type: "string" } }, beforeId: { type: "string" }, afterId: { type: "string" } }, required: ["nodeIds"] } },
  { name: "setTitle", description: "Set the document title.", parameters: { type: "object", properties: { title: { type: "string" } }, required: ["title"] } },
  { name: "setPublishing", description: "Merge document publishing settings.", parameters: { type: "object", properties: { publishing: { type: "object" } }, required: ["publishing"] } },
  { name: "compileDocument", description: "Ask the client to compile the live Plate document and return diagnostics.", parameters: { type: "object", properties: {} } },
  { name: "showChanges", description: "Summarize native Plate changes since this turn started.", parameters: { type: "object", properties: {} } },
  { name: "askUser", description: "Ask the user a clarifying question when the request is genuinely ambiguous.", parameters: { type: "object", properties: { question: { type: "string" }, options: { type: "array", items: { type: "string" } }, allowCustom: { type: "boolean" }, questionId: { type: "string" } }, required: ["question"] } },
  { name: "complete", description: "Finish after validating the requested edits.", parameters: { type: "object", properties: { changesMade: { type: "array", items: { type: "string" } }, validation: { type: "string" }, message: { type: "string" } }, required: ["changesMade", "validation", "message"] } },
]

export interface ToolResult {
  toolName: string
  success: boolean
  error?: string
  operation?: Operation
  state?: { content?: DocumentContent; title?: string; publishing?: PublishingSettings }
}

function topLevelIds(content: DocumentContent): Set<string> {
  return new Set(content.map((node) => (node as { id?: unknown })?.id).filter((id): id is string => typeof id === "string"))
}

function validateContent(content: unknown): string | null {
  const result = documentContentSchema.safeParse(content)
  return result.success ? null : result.error.issues[0]?.message ?? "Invalid Plate content"
}

function validateNode(node: unknown): string | null {
  const error = validateContent([node])
  return error
}

function result(name: string, session: Session, operation?: Operation): ToolResult {
  return { toolName: name, success: true, operation, state: { content: session.content, title: session.title, publishing: session.publishing } }
}

export function executeTool(name: string, args: Record<string, unknown> | null | undefined, session: Session, initialContent: string): ToolResult {
  const input = args ?? {}
  try {
    switch (name) {
      case "readDocument": {
        const ids = Array.isArray(input.ids) ? input.ids.filter((id): id is string => typeof id === "string") : []
        const nodes = ids.length ? session.content.filter((node) => ids.includes((node as { id?: string }).id ?? "")) : session.content
        return { ...result(name, session), state: { content: nodes } }
      }
      case "insertNodes": {
        const nodes = input.nodes
        if (!Array.isArray(nodes) || nodes.length === 0) return { toolName: name, success: false, error: "insertNodes requires a non-empty nodes array" }
        const nodeError = nodes.map(validateNode).find(Boolean)
        if (nodeError) return { toolName: name, success: false, error: nodeError }
        const ids = nodes.map((node) => (node as { id: string }).id)
        const currentIds = topLevelIds(session.content)
        if (new Set(ids).size !== ids.length || ids.some((id) => currentIds.has(id))) return { toolName: name, success: false, error: "insertNodes contains duplicate or already-used node IDs" }
        const beforeId = typeof input.beforeId === "string" ? input.beforeId : null
        const afterId = typeof input.afterId === "string" ? input.afterId : null
        if (beforeId && afterId) return { toolName: name, success: false, error: "Choose beforeId or afterId, not both" }
        let index = session.content.length
        if (beforeId || afterId) {
          const target = session.content.findIndex((node) => (node as { id?: string }).id === (beforeId ?? afterId))
          if (target < 0) return { toolName: name, success: false, error: "Insertion target node was not found" }
          index = beforeId ? target : target + 1
        }
        session.content = [...session.content.slice(0, index), ...nodes, ...session.content.slice(index)]
        return result(name, session, { type: name, nodes, ...(beforeId ? { beforeId } : {}), ...(afterId ? { afterId } : {}) })
      }
      case "replaceNode": {
        const nodeId = typeof input.nodeId === "string" ? input.nodeId : ""
        const node = input.node as { id?: unknown }
        if (!nodeId || !node || node.id !== nodeId) return { toolName: name, success: false, error: "Replacement node must retain nodeId" }
        const nodeError = validateNode(node)
        if (nodeError) return { toolName: name, success: false, error: nodeError }
        const index = session.content.findIndex((candidate) => (candidate as { id?: string }).id === nodeId)
        if (index < 0) return { toolName: name, success: false, error: "Replacement node was not found" }
        session.content = session.content.map((candidate, candidateIndex) => candidateIndex === index ? node : candidate)
        return result(name, session, { type: name, nodeId, node })
      }
      case "removeNodes": {
        const nodeIds = Array.isArray(input.nodeIds) ? input.nodeIds.filter((id): id is string => typeof id === "string") : []
        if (nodeIds.length === 0) return { toolName: name, success: false, error: "removeNodes requires nodeIds" }
        const currentIds = topLevelIds(session.content)
        if (nodeIds.some((id) => !currentIds.has(id))) return { toolName: name, success: false, error: "A node to remove was not found" }
        session.content = session.content.filter((node) => !nodeIds.includes((node as { id?: string }).id ?? ""))
        return result(name, session, { type: name, nodeIds })
      }
      case "moveNodes": {
        const nodeIds = Array.isArray(input.nodeIds) ? input.nodeIds.filter((id): id is string => typeof id === "string") : []
        const beforeId = typeof input.beforeId === "string" ? input.beforeId : null
        const afterId = typeof input.afterId === "string" ? input.afterId : null
        if (!nodeIds.length || (beforeId && afterId)) return { toolName: name, success: false, error: "moveNodes requires nodeIds and one optional target" }
        const ids = topLevelIds(session.content)
        if (nodeIds.some((id) => !ids.has(id)) || (beforeId && !ids.has(beforeId)) || (afterId && !ids.has(afterId))) return { toolName: name, success: false, error: "A move node or target was not found" }
        if ((beforeId && nodeIds.includes(beforeId)) || (afterId && nodeIds.includes(afterId))) return { toolName: name, success: false, error: "A move target cannot be moved at the same time" }
        const moving = session.content.filter((node) => nodeIds.includes((node as { id?: string }).id ?? ""))
        const remaining = session.content.filter((node) => !nodeIds.includes((node as { id?: string }).id ?? ""))
        let index = remaining.length
        const targetId = beforeId ?? afterId
        if (targetId) {
          const target = remaining.findIndex((node) => (node as { id?: string }).id === targetId)
          index = target + (beforeId ? 0 : 1)
        }
        session.content = [...remaining.slice(0, index), ...moving, ...remaining.slice(index)]
        return result(name, session, { type: name, nodeIds, ...(beforeId ? { beforeId } : {}), ...(afterId ? { afterId } : {}) })
      }
      case "setTitle": {
        if (typeof input.title !== "string" || input.title.length > 500) return { toolName: name, success: false, error: "Title must be a string of at most 500 characters" }
        session.title = input.title
        return result(name, session, { type: name, title: session.title })
      }
      case "setPublishing": {
        const publishing = input.publishing
        if (!publishing || typeof publishing !== "object" || Array.isArray(publishing)) return { toolName: name, success: false, error: "publishing must be an object" }
        const parsed = publishingSchema.safeParse(publishing)
        if (!parsed.success) return { toolName: name, success: false, error: "Invalid publishing settings" }
        session.publishing = { ...session.publishing, ...parsed.data }
        return result(name, session, { type: name, publishing: parsed.data })
      }
      case "compileDocument":
        return result(name, session, { type: name })
      case "showChanges": {
        const before = JSON.parse(initialContent) as unknown
        return { ...result(name, session), state: { content: session.content }, operation: { type: name, before, after: session.content } }
      }
      case "askUser":
        session.status = "waiting"
        return { ...result(name, session, { type: name, ...input }), state: { content: session.content, title: session.title, publishing: session.publishing } }
      case "complete":
        session.status = "complete"
        return { ...result(name, session, { type: name, ...input }), state: { content: session.content, title: session.title, publishing: session.publishing } }
      default:
        return { toolName: name, success: false, error: `Unsupported agent operation: ${name}` }
    }
  } catch (error) {
    return { toolName: name, success: false, error: error instanceof Error ? error.message : "Invalid operation" }
  }
}
