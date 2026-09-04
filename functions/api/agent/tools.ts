import { publishingSchema, variableSchema } from "../utils/document-validation"
import { createAgentTemplate } from "./templates"
import { validateAgentContent, validateAgentState, computeAgentDocumentDigest } from "./document"
import type { Session, DocumentContent, PublishingSettings, VariableDefinition } from "./types"

type Operation = Record<string, unknown>

const nodeSchema = {
  type: "object",
  properties: { id: { type: "string" }, type: { type: "string" }, children: { type: "array" } },
  required: ["id", "type", "children"],
  additionalProperties: true,
}

export const TOOL_DEFINITIONS = [
  { name: "readDocument", description: "Read the current native Plate document or selected top-level nodes by stable ID. The result also includes title, publishing settings, and variables.", parameters: { type: "object", properties: { ids: { type: "array", items: { type: "string" } } } } },
  { name: "insertNodes", description: "Insert one or more complete native Plate nodes before or after a top-level node, or append them. Every inserted node must use a fresh stable ID.", parameters: { type: "object", properties: { nodes: { type: "array", items: nodeSchema }, beforeId: { type: "string" }, afterId: { type: "string" } }, required: ["nodes"] } },
  { name: "replaceNode", description: "Replace one complete top-level native Plate node by stable ID. The replacement must retain that node ID and all required native fields.", parameters: { type: "object", properties: { nodeId: { type: "string" }, node: nodeSchema }, required: ["nodeId", "node"] } },
  { name: "removeNodes", description: "Remove top-level native Plate nodes by stable ID.", parameters: { type: "object", properties: { nodeIds: { type: "array", items: { type: "string" } } }, required: ["nodeIds"] } },
  { name: "moveNodes", description: "Move top-level native Plate nodes before or after another top-level node.", parameters: { type: "object", properties: { nodeIds: { type: "array", items: { type: "string" } }, beforeId: { type: "string" }, afterId: { type: "string" } }, required: ["nodeIds"] } },
  { name: "setTitle", description: "Set the document title.", parameters: { type: "object", properties: { title: { type: "string" } }, required: ["title"] } },
  { name: "setPublishing", description: "Merge document publishing settings used by the Typst PDF export.", parameters: { type: "object", properties: { publishing: { type: "object" } }, required: ["publishing"] } },
  { name: "setVariables", description: "Replace the document's named variables used during PDF compilation. Variable keys must be unique.", parameters: { type: "object", properties: { variables: { type: "array", items: { type: "object", properties: { key: { type: "string" }, value: { type: "string" } }, required: ["key", "value"] } } }, required: ["variables"] } },
  { name: "selectTemplate", description: "Apply a trusted native template to an empty document. Supported templates: blank, welcome, academic-report, technical-doc, simple-essay, lab-report.", parameters: { type: "object", properties: { templateId: { type: "string" } }, required: ["templateId"] } },
  { name: "compileDocument", description: "Ask the client to compile the live native Plate document and return diagnostics.", parameters: { type: "object", properties: {} } },
  { name: "showChanges", description: "Summarize native Plate changes since this turn started.", parameters: { type: "object", properties: {} } },
  { name: "askUser", description: "Ask the user a clarifying question when the request is genuinely ambiguous.", parameters: { type: "object", properties: { question: { type: "string" }, options: { type: "array", items: { type: "string" } }, allowCustom: { type: "boolean" }, questionId: { type: "string" } }, required: ["question"] } },
  { name: "complete", description: "Finish after validating the requested native Plate edits.", parameters: { type: "object", properties: { changesMade: { type: "array", items: { type: "string" } }, validation: { type: "string" }, message: { type: "string" } }, required: ["changesMade", "validation", "message"] } },
]

export interface ToolResult {
  toolName: string
  success: boolean
  error?: string
  operation?: Operation
  state?: {
    content?: DocumentContent
    title?: string
    publishing?: PublishingSettings
    variables?: VariableDefinition[]
    documentDigest?: string
  }
}

function topLevelIds(content: DocumentContent): Set<string> {
  return new Set(content.map((node) => node.id))
}

function isDocumentEmpty(content: DocumentContent): boolean {
  if (!Array.isArray(content) || content.length === 0) return true
  if (content.length === 1) {
    const first = content[0] as { type?: string; children?: Array<{ text?: string }> }
    if (first && (first.type === "p" || first.type === "paragraph")) {
      const children = first.children
      if (!Array.isArray(children) || children.length === 0) return true
      if (children.length === 1 && children[0]?.text === "") return true
    }
  }
  return false
}

function validateNode(node: unknown): string | null {
  const error = validateAgentContent([node])
  return error.success ? null : error.message
}

function stateFor(session: Session): ToolResult["state"] {
  const variables = session.variables ?? []
  return {
    content: session.content,
    title: session.title,
    publishing: session.publishing,
    variables,
    documentDigest: computeAgentDocumentDigest({ content: session.content, title: session.title, publishing: session.publishing, variables }),
  }
}

function result(name: string, session: Session, operation?: Operation): ToolResult {
  return { toolName: name, success: true, operation, state: stateFor(session) }
}

function commitContent(session: Session, content: unknown): string | null {
  const validated = validateAgentContent(content)
  if (!validated.success) return validated.message
  session.content = validated.data
  return null
}

function commitState(session: Session, state: { content?: unknown; title?: unknown; publishing?: unknown; variables?: unknown }): string | null {
  const validated = validateAgentState({
    content: state.content ?? session.content,
    title: state.title ?? session.title,
    publishing: state.publishing ?? session.publishing,
    variables: state.variables ?? session.variables ?? [],
  })
  if (!validated.success) return validated.message
  session.content = validated.data.content
  session.title = validated.data.title
  session.publishing = validated.data.publishing
  session.variables = validated.data.variables
  return null
}

export function executeTool(name: string, args: Record<string, unknown> | null | undefined, session: Session, initialContent: string): ToolResult {
  const input = args ?? {}
  try {
    const initialState = validateAgentState({ content: session.content, title: session.title, publishing: session.publishing, variables: session.variables ?? [] })
    if (!initialState.success) return { toolName: name, success: false, error: `Session contains invalid V2 state: ${initialState.message}` }
    session.variables = initialState.data.variables

    switch (name) {
      case "readDocument": {
        const ids = Array.isArray(input.ids) ? input.ids.filter((id): id is string => typeof id === "string") : []
        const nodes = ids.length ? session.content.filter((node) => ids.includes(node.id)) : session.content
        return { ...result(name, session), state: { ...stateFor(session), content: nodes } }
      }
      case "insertNodes": {
        const rawNodes = input.nodes
        if (!Array.isArray(rawNodes) || rawNodes.length === 0) return { toolName: name, success: false, error: "insertNodes requires a non-empty nodes array" }
        const nodeError = rawNodes.map(validateNode).find(Boolean)
        if (nodeError) return { toolName: name, success: false, error: nodeError }
        const nodes = rawNodes as DocumentContent
        const ids = nodes.map((node) => node.id)
        const currentIds = topLevelIds(session.content)
        if (new Set(ids).size !== ids.length || ids.some((id) => currentIds.has(id))) return { toolName: name, success: false, error: "insertNodes contains duplicate or already-used node IDs" }
        const beforeId = typeof input.beforeId === "string" ? input.beforeId : null
        const afterId = typeof input.afterId === "string" ? input.afterId : null
        if (beforeId && afterId) return { toolName: name, success: false, error: "Choose beforeId or afterId, not both" }
        let index = session.content.length
        if (beforeId || afterId) {
          const target = session.content.findIndex((node) => node.id === (beforeId ?? afterId))
          if (target < 0) return { toolName: name, success: false, error: "Insertion target node was not found" }
          index = beforeId ? target : target + 1
        }
        const next = [...session.content.slice(0, index), ...nodes, ...session.content.slice(index)]
        const error = commitContent(session, next)
        if (error) return { toolName: name, success: false, error }
        return result(name, session, { type: name, nodes, ...(beforeId ? { beforeId } : {}), ...(afterId ? { afterId } : {}) })
      }
      case "replaceNode": {
        const nodeId = typeof input.nodeId === "string" ? input.nodeId : ""
        const node = input.node
        if (!nodeId || !node || typeof node !== "object" || (node as { id?: unknown }).id !== nodeId) return { toolName: name, success: false, error: "Replacement node must retain nodeId" }
        const nodeError = validateNode(node)
        if (nodeError) return { toolName: name, success: false, error: nodeError }
        const index = session.content.findIndex((candidate) => candidate.id === nodeId)
        if (index < 0) return { toolName: name, success: false, error: "Replacement node was not found" }
        const next = session.content.map((candidate, candidateIndex) => candidateIndex === index ? node : candidate)
        const error = commitContent(session, next)
        if (error) return { toolName: name, success: false, error }
        return result(name, session, { type: name, nodeId, node })
      }
      case "removeNodes": {
        const nodeIds = Array.isArray(input.nodeIds) ? input.nodeIds.filter((id): id is string => typeof id === "string") : []
        if (nodeIds.length === 0) return { toolName: name, success: false, error: "removeNodes requires nodeIds" }
        const currentIds = topLevelIds(session.content)
        if (nodeIds.some((id) => !currentIds.has(id))) return { toolName: name, success: false, error: "A node to remove was not found" }
        const next = session.content.filter((node) => !nodeIds.includes(node.id))
        const error = commitContent(session, next)
        if (error) return { toolName: name, success: false, error }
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
        const moving = session.content.filter((node) => nodeIds.includes(node.id))
        const remaining = session.content.filter((node) => !nodeIds.includes(node.id))
        let index = remaining.length
        const targetId = beforeId ?? afterId
        if (targetId) {
          const target = remaining.findIndex((node) => node.id === targetId)
          index = target + (beforeId ? 0 : 1)
        }
        const error = commitContent(session, [...remaining.slice(0, index), ...moving, ...remaining.slice(index)])
        if (error) return { toolName: name, success: false, error }
        return result(name, session, { type: name, nodeIds, ...(beforeId ? { beforeId } : {}), ...(afterId ? { afterId } : {}) })
      }
      case "setTitle": {
        if (typeof input.title !== "string" || input.title.length > 500) return { toolName: name, success: false, error: "Title must be a string of at most 500 characters" }
        const error = commitState(session, { title: input.title })
        if (error) return { toolName: name, success: false, error }
        return result(name, session, { type: name, title: session.title })
      }
      case "setPublishing": {
        const publishing = input.publishing
        if (!publishing || typeof publishing !== "object" || Array.isArray(publishing)) return { toolName: name, success: false, error: "publishing must be an object" }
        const parsed = publishingSchema.safeParse(publishing)
        if (!parsed.success) return { toolName: name, success: false, error: "Invalid publishing settings" }
        const nextPublishing = { ...session.publishing, ...parsed.data }
        const error = commitState(session, { publishing: nextPublishing })
        if (error) return { toolName: name, success: false, error }
        return result(name, session, { type: name, publishing: parsed.data })
      }
      case "setVariables": {
        const variables = input.variables
        const parsed = variableSchema.array().safeParse(variables)
        if (!parsed.success) return { toolName: name, success: false, error: "variables must be an array of {key, value} objects" }
        const keys = new Set<string>()
        for (const variable of parsed.data) {
          if (keys.has(variable.key)) return { toolName: name, success: false, error: "Variable keys must be unique" }
          keys.add(variable.key)
        }
        const error = commitState(session, { variables: parsed.data })
        if (error) return { toolName: name, success: false, error }
        return result(name, session, { type: name, variables: parsed.data })
      }
      case "selectTemplate": {
        const templateId = typeof input.templateId === "string" ? input.templateId : ""
        if (!isDocumentEmpty(session.content)) return { toolName: name, success: false, error: "Templates can only be applied to an empty document" }
        const template = createAgentTemplate(templateId)
        if (!template) return { toolName: name, success: false, error: "Unknown native template" }
        const error = commitState(session, { content: template.content, publishing: template.publishing })
        if (error) return { toolName: name, success: false, error }
        return result(name, session, { type: name, templateId: template.id, nodes: template.content, publishing: template.publishing })
      }
      case "compileDocument":
        return result(name, session, { type: name })
      case "showChanges": {
        const before = JSON.parse(initialContent) as unknown
        return { ...result(name, session), state: { ...stateFor(session), content: session.content }, operation: { type: name, before, after: session.content } }
      }
      case "askUser":
        session.status = "waiting"
        return { ...result(name, session, { type: name, ...input }), state: stateFor(session) }
      case "complete":
        session.status = "complete"
        return { ...result(name, session, { type: name, ...input }), state: stateFor(session) }
      default:
        return { toolName: name, success: false, error: `Unsupported agent operation: ${name}` }
    }
  } catch (error) {
    return { toolName: name, success: false, error: error instanceof Error ? error.message : "Invalid operation" }
  }
}
