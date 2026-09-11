import { publishingSchema, variableSchema } from "../utils/document-validation"
import { createAgentTemplate } from "./templates"
import { validateAgentContent, validateAgentState, computeAgentDocumentDigest } from "./document"
import { buildDocumentManifest } from "./messages"
import type { Session, DocumentContent, PublishingSettings, VariableDefinition } from "./types"

const MAX_READ_DOCUMENT_BYTES = 64_000

type Operation = Record<string, unknown>

const nodeSchema = {
  type: "object",
  properties: { id: { type: "string" }, type: { type: "string" }, children: { type: "array" } },
  required: ["id", "type", "children"],
  allOf: [{
    if: { properties: { type: { enum: ["equation", "inline_equation"] } } },
    then: { required: ["texExpression"], properties: { texExpression: { type: "string" } } },
  }],
  additionalProperties: true,
}

export const TOOL_DEFINITIONS = [
  { name: "readDocument", description: "Read bounded native Plate nodes by stable ID or range. Without ids, returns a small range from the manifest; use ids before editing. The result also includes title, publishing settings, and variables.", parameters: { type: "object", properties: { ids: { type: "array", items: { type: "string" }, maxItems: 20 }, offset: { type: "integer", minimum: 0, maximum: 500 }, limit: { type: "integer", minimum: 1, maximum: 20 } } } },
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
  { name: "complete", description: "Finish after validating the requested native Plate edits. changesMade is checked against the actual staged document; if no edit was needed, pass an empty array and explicitly explain why in validation or message.", parameters: { type: "object", properties: { changesMade: { type: "array", items: { type: "string" } }, validation: { type: "string" }, message: { type: "string" } }, required: ["changesMade", "validation", "message"] } },
]

export const CONTROL_TOOL_NAMES = new Set(["askUser", "compileDocument", "complete"])

export interface ParsedToolCall {
  toolCallId: string
  name: string
  args: Record<string, unknown>
}

export interface ValidateToolBatchResult {
  valid: boolean
  error?: string
  calls?: ParsedToolCall[]
}

export function validateSingleToolArgs(name: string, args: Record<string, unknown>): { valid: boolean; error?: string } {
  switch (name) {
    case "readDocument": {
      if (args.ids !== undefined && (!Array.isArray(args.ids) || args.ids.some((id) => typeof id !== "string"))) {
        return { valid: false, error: "readDocument: ids must be an array of strings" }
      }
      if (args.offset !== undefined && (!Number.isInteger(args.offset) || (args.offset as number) < 0)) {
        return { valid: false, error: "readDocument: offset must be a non-negative integer" }
      }
      if (args.limit !== undefined && (!Number.isInteger(args.limit) || (args.limit as number) < 1)) {
        return { valid: false, error: "readDocument: limit must be a positive integer" }
      }
      return { valid: true }
    }
    case "insertNodes": {
      if (!Array.isArray(args.nodes) || args.nodes.length === 0) {
        return { valid: false, error: "insertNodes: nodes must be a non-empty array of Plate nodes" }
      }
      for (const node of args.nodes) {
        if (!node || typeof node !== "object" || typeof (node as any).id !== "string" || typeof (node as any).type !== "string" || !Array.isArray((node as any).children)) {
          return { valid: false, error: "insertNodes: each node must have id, type, and children" }
        }
      }
      if (args.beforeId !== undefined && typeof args.beforeId !== "string") {
        return { valid: false, error: "insertNodes: beforeId must be a string" }
      }
      if (args.afterId !== undefined && typeof args.afterId !== "string") {
        return { valid: false, error: "insertNodes: afterId must be a string" }
      }
      if (args.beforeId && args.afterId) {
        return { valid: false, error: "insertNodes: provide beforeId or afterId, not both" }
      }
      return { valid: true }
    }
    case "replaceNode": {
      if (typeof args.nodeId !== "string" || !args.nodeId) {
        return { valid: false, error: "replaceNode: nodeId is required" }
      }
      const node = args.node as any
      if (!node || typeof node !== "object" || node.id !== args.nodeId || typeof node.type !== "string" || !Array.isArray(node.children)) {
        return { valid: false, error: "replaceNode: node must be an object with matching id, type, and children" }
      }
      return { valid: true }
    }
    case "removeNodes": {
      if (!Array.isArray(args.nodeIds) || args.nodeIds.length === 0 || args.nodeIds.some((id) => typeof id !== "string")) {
        return { valid: false, error: "removeNodes: nodeIds must be a non-empty array of strings" }
      }
      return { valid: true }
    }
    case "moveNodes": {
      if (!Array.isArray(args.nodeIds) || args.nodeIds.length === 0 || args.nodeIds.some((id) => typeof id !== "string")) {
        return { valid: false, error: "moveNodes: nodeIds must be a non-empty array of strings" }
      }
      if (args.beforeId !== undefined && (typeof args.beforeId !== "string" || !args.beforeId)) {
        return { valid: false, error: "moveNodes: beforeId must be a string" }
      }
      if (args.afterId !== undefined && (typeof args.afterId !== "string" || !args.afterId)) {
        return { valid: false, error: "moveNodes: afterId must be a string" }
      }
      if (args.beforeId && args.afterId) {
        return { valid: false, error: "moveNodes: provide beforeId or afterId, not both" }
      }
      return { valid: true }
    }
    case "setTitle": {
      if (typeof args.title !== "string" || args.title.length > 500) {
        return { valid: false, error: "setTitle: title must be a string up to 500 characters" }
      }
      return { valid: true }
    }
    case "setPublishing": {
      if (!args.publishing || typeof args.publishing !== "object" || Array.isArray(args.publishing)) {
        return { valid: false, error: "setPublishing: publishing must be an object" }
      }
      return { valid: true }
    }
    case "setVariables": {
      if (!Array.isArray(args.variables)) {
        return { valid: false, error: "setVariables: variables must be an array of {key, value} objects" }
      }
      return { valid: true }
    }
    case "selectTemplate": {
      if (typeof args.templateId !== "string" || !args.templateId) {
        return { valid: false, error: "selectTemplate: templateId must be a string" }
      }
      return { valid: true }
    }
    case "showChanges":
      return { valid: true }
    case "compileDocument":
      return { valid: true }
    case "askUser": {
      if (typeof args.question !== "string" || !args.question.trim()) {
        return { valid: false, error: "askUser: question is required" }
      }
      if (args.options !== undefined && (!Array.isArray(args.options) || args.options.some((o) => typeof o !== "string"))) {
        return { valid: false, error: "askUser: options must be an array of strings" }
      }
      return { valid: true }
    }
    case "complete": {
      if (!Array.isArray(args.changesMade) || args.changesMade.some((item) => typeof item !== "string")) {
        return { valid: false, error: "complete: changesMade must be an array of strings" }
      }
      if (typeof args.validation !== "string") {
        return { valid: false, error: "complete: validation must be a string" }
      }
      if (typeof args.message !== "string" || !args.message.trim()) {
        return { valid: false, error: "complete: message is required" }
      }
      return { valid: true }
    }
    default:
      return { valid: false, error: `Unknown tool: ${name}` }
  }
}

export function validateToolBatch(rawCalls: unknown[]): ValidateToolBatchResult {
  if (!Array.isArray(rawCalls) || rawCalls.length === 0) {
    return { valid: false, error: "No tool calls in batch" }
  }

  const parsedCalls: ParsedToolCall[] = []
  const callIds = new Set<string>()
  let controlCallCount = 0
  let controlCallIndex = -1

  for (let i = 0; i < rawCalls.length; i++) {
    const raw = rawCalls[i]
    if (!raw || typeof raw !== "object") {
      return { valid: false, error: `Invalid tool call format at index ${i}` }
    }
    const candidate = raw as Record<string, unknown>
    const id = String(candidate.toolCallId || candidate.id || `call_${i}`)
    if (callIds.has(id)) return { valid: false, error: `Duplicate tool call ID: ${id}` }
    callIds.add(id)
    const name = String(candidate.toolName || candidate.name || "")
    if (!name) {
      return { valid: false, error: `Missing tool name at index ${i}` }
    }

    const rawArgs = candidate.input ?? candidate.args ?? candidate.parameters ?? {}
    if (!rawArgs || typeof rawArgs !== "object" || Array.isArray(rawArgs)) {
      return { valid: false, error: `Tool arguments for ${name} must be an object` }
    }
    const args = (typeof rawArgs === "object" && rawArgs !== null && !Array.isArray(rawArgs))
      ? rawArgs as Record<string, unknown>
      : {}

    const validation = validateSingleToolArgs(name, args)
    if (!validation.valid) {
      return { valid: false, error: validation.error }
    }

    if (CONTROL_TOOL_NAMES.has(name)) {
      controlCallCount++
      controlCallIndex = i
    }

    parsedCalls.push({ toolCallId: id, name, args })
  }

  if (controlCallCount > 1) {
    return {
      valid: false,
      error: `Multiple control tool calls found (${controlCallCount}). Only at most one control tool (askUser, compileDocument, or complete) is permitted per turn step, and it must be the final tool call.`,
    }
  }

  if (controlCallCount === 1 && controlCallIndex !== parsedCalls.length - 1) {
    return {
      valid: false,
      error: `Control tool call "${parsedCalls[controlCallIndex].name}" must be the last tool call in the batch.`,
    }
  }

  return { valid: true, calls: parsedCalls }
}

export interface ToolResult {
  toolName: string
  success: boolean
  error?: string
  operation?: Operation
  state?: {
    content?: DocumentContent
    documentManifest?: string
    title?: string
    publishing?: PublishingSettings
    variables?: VariableDefinition[]
    documentDigest?: string
  }
}

export type AgentResumeInput =
  | { type: "answer"; questionId?: string; resumeToken: string; answer: string }
  | { type: "compile_result"; resumeToken: string; ok: boolean; diagnostics: string[] }
  | { type: "continue"; resumeToken: string }

/**
 * Resume a paused tool call in place. The assistant tool-call and its tool
 * result remain adjacent, so every provider sees a valid history and no
 * synthetic SYSTEM/user message is persisted.
 */
export function applyAgentResume(session: Session, input: AgentResumeInput): boolean {
  if (input.type === "continue") return true
  for (let assistantIndex = session.messages.length - 1; assistantIndex >= 0; assistantIndex--) {
    const assistant = session.messages[assistantIndex]
    if (assistant.role !== "assistant" || !Array.isArray(assistant.content)) continue
    const call = assistant.content.find((part) => {
      if (!part || typeof part !== "object" || part.type !== "tool-call") return false
      const toolName = part.toolName || (part as { name?: unknown }).name
      if (input.type === "answer" && toolName !== "askUser") return false
      if (input.type === "compile_result" && toolName !== "compileDocument") return false
      if (input.type === "answer" && input.questionId) {
        const args = (part.input ?? part.args ?? {}) as Record<string, unknown>
        // Older tool calls did not carry questionId. The reverse walk makes
        // the most recent unresolved askUser call the safe fallback.
        return typeof args.questionId !== "string" || args.questionId === input.questionId
      }
      return true
    })
    if (!call || typeof call !== "object") continue
    const callId = call.toolCallId || call.id
    if (typeof callId !== "string" || !callId) continue
    for (let toolIndex = assistantIndex + 1; toolIndex < session.messages.length; toolIndex++) {
      const toolMessage = session.messages[toolIndex]
      if (toolMessage.role !== "tool" || !Array.isArray(toolMessage.content)) break
      const partIndex = toolMessage.content.findIndex((part) => part?.type === "tool-result" && (part.toolCallId || part.id) === callId)
      if (partIndex < 0) continue
      const part = toolMessage.content[partIndex]
      const previousValue = part.output?.value && typeof part.output.value === "object" ? part.output.value as Record<string, unknown> : {}
      const operation = previousValue.operation && typeof previousValue.operation === "object" ? previousValue.operation as Record<string, unknown> : {}
      const value = input.type === "answer"
        ? { ...previousValue, status: "answered", answer: input.answer, questionId: input.questionId ?? operation.questionId }
        : { ...previousValue, status: "compiled", ok: input.ok, diagnostics: input.diagnostics }
      const updatedPart = { ...part, output: { type: "json", value: { ...value, operation: { ...operation, ...(input.type === "compile_result" ? { ok: input.ok, diagnostics: input.diagnostics } : {}) } } } }
      session.messages[toolIndex] = { ...toolMessage, content: toolMessage.content.map((candidate, index) => index === partIndex ? updatedPart : candidate) }
      return true
    }
  }
  return false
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
  const error = validateAgentContent([node])
  return error.success ? null : error.message
}

function stateFor(session: Session, selectedContent?: DocumentContent): ToolResult["state"] {
  const variables = session.variables ?? []
  return {
    ...(selectedContent ? { content: selectedContent } : {}),
    documentManifest: buildDocumentManifest(session.content),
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

export function executeTool(
  name: string,
  args: Record<string, unknown> | null | undefined,
  session: Session,
  initialContent: string,
  options?: { signal?: AbortSignal },
): ToolResult {
  const input = args ?? {}
  try {
    if (options?.signal?.aborted) return { toolName: name, success: false, error: "AGENT_ABORTED" }
    const initialState = validateAgentState({ content: session.content, title: session.title, publishing: session.publishing, variables: session.variables ?? [] })
    if (!initialState.success) return { toolName: name, success: false, error: `Session contains invalid V2 state: ${initialState.message}` }
    session.variables = initialState.data.variables

    switch (name) {
      case "readDocument": {
        const ids = Array.isArray(input.ids) ? input.ids.filter((id): id is string => typeof id === "string") : []
        const offset = typeof input.offset === "number" && Number.isInteger(input.offset) && input.offset >= 0 ? input.offset : 0
        const requestedLimit = typeof input.limit === "number" && Number.isInteger(input.limit) && input.limit > 0 ? input.limit : 20
        const limit = Math.min(requestedLimit, 20)
        const candidates = ids.length
          ? session.content.filter((node) => ids.includes(node.id)).slice(0, limit)
          : session.content.slice(offset, offset + limit)
        const nodes: DocumentContent = []
        let bytes = 2
        for (const node of candidates) {
          const nodeBytes = new TextEncoder().encode(JSON.stringify(node)).byteLength + 1
          if (bytes + nodeBytes > MAX_READ_DOCUMENT_BYTES) break
          nodes.push(node)
          bytes += nodeBytes
        }
        return { ...result(name, session), state: stateFor(session, nodes) }
      }
      case "insertNodes": {
        const rawInputNodes = input.nodes
        if (!Array.isArray(rawInputNodes) || rawInputNodes.length === 0) return { toolName: name, success: false, error: "insertNodes requires a non-empty nodes array" }
        const rawNodes = rawInputNodes.map(normalizeAgentNode)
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
        const rawNode = input.node
        if (!nodeId || !rawNode || typeof rawNode !== "object" || (rawNode as { id?: unknown }).id !== nodeId) return { toolName: name, success: false, error: "Replacement node must retain nodeId" }
        const node = normalizeAgentNode(rawNode)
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
        let before: unknown[] = []
        try { before = JSON.parse(initialContent) as unknown[] } catch { /* defensive */ }
        const beforeById = new Map(
          before
            .filter((node): node is { id: string } => !!node && typeof node === "object" && typeof (node as { id?: unknown }).id === "string")
            .map((node) => [node.id, node] as const),
        )
        const afterIds = new Set(session.content.map((node) => node.id))
        const changedNodeIds = session.content
          .filter((node) => {
            const previous = beforeById.get(node.id)
            return !previous || JSON.stringify(previous) !== JSON.stringify(node)
          })
          .map((node) => node.id)
        for (const previousId of beforeById.keys()) if (!afterIds.has(previousId)) changedNodeIds.push(previousId)
        return {
          ...result(name, session),
          operation: {
            type: name,
            beforeNodeCount: before.length,
            afterNodeCount: session.content.length,
            changedNodeIds: [...new Set(changedNodeIds)],
          },
        }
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
