import { validateAgentContent, validateAgentState, computeAgentDocumentDigest } from "./document"
import { buildDocumentManifest } from "./messages"
import type { Session, DocumentContent, PublishingSettings, VariableDefinition } from "./types"
import { applyDocumentOperation, generateDocumentOperation, type ToolAuthorizationPolicy } from "./tool-operations"
import { MAX_DOC_NODES, MAX_NODE_DATA, serializedSize } from "../utils/limits"

const MAX_READ_DOCUMENT_BYTES = 64_000
const MAX_TOOL_BATCH = 32
const MAX_TOOL_ID_LENGTH = 200
const MAX_TOOL_NAME_LENGTH = 100
const MAX_QUESTION_LENGTH = 10_000
const MAX_QUESTION_OPTIONS = 20
const MAX_QUESTION_OPTION_LENGTH = 500

type Operation = Record<string, unknown>

function objectRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function stringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string")
}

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

export type ToolExecutionSession = Pick<Session, "content" | "title" | "publishing" | "variables"> & {
  status: Session["status"]
}

export interface ValidateToolBatchResult {
  valid: boolean
  error?: string
  calls?: ParsedToolCall[]
}

export function validateSingleToolArgs(name: string, args: Record<string, unknown>): { valid: boolean; error?: string } {
  switch (name) {
    case "readDocument": {
      if (args.ids !== undefined && (!Array.isArray(args.ids) || args.ids.length > 20 || args.ids.some((id) => typeof id !== "string" || id.length === 0))) {
        return { valid: false, error: "readDocument: ids must be an array of strings" }
      }
      if (args.offset !== undefined && (!Number.isInteger(args.offset) || (args.offset as number) < 0 || (args.offset as number) > MAX_DOC_NODES)) {
        return { valid: false, error: "readDocument: offset must be a non-negative integer" }
      }
      if (args.limit !== undefined && (!Number.isInteger(args.limit) || (args.limit as number) < 1 || (args.limit as number) > 20)) {
        return { valid: false, error: "readDocument: limit must be a positive integer" }
      }
      return { valid: true }
    }
    case "insertNodes": {
      if (!Array.isArray(args.nodes) || args.nodes.length === 0 || args.nodes.length > MAX_DOC_NODES) {
        return { valid: false, error: "insertNodes: nodes must be a non-empty array of Plate nodes" }
      }
      for (const node of args.nodes) {
        const record = objectRecord(node)
        if (!record || typeof record.id !== "string" || record.id.length === 0 || typeof record.type !== "string" || !Array.isArray(record.children) || serializedSize(node) > MAX_NODE_DATA) {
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
      const node = objectRecord(args.node)
      if (!node || node.id !== args.nodeId || typeof node.type !== "string" || !Array.isArray(node.children) || serializedSize(node) > MAX_NODE_DATA) {
        return { valid: false, error: "replaceNode: node must be an object with matching id, type, and children" }
      }
      return { valid: true }
    }
    case "removeNodes": {
      if (!Array.isArray(args.nodeIds) || args.nodeIds.length === 0 || args.nodeIds.length > MAX_DOC_NODES || args.nodeIds.some((id) => typeof id !== "string" || id.length === 0) || new Set(args.nodeIds).size !== args.nodeIds.length) {
        return { valid: false, error: "removeNodes: nodeIds must be a non-empty array of strings" }
      }
      return { valid: true }
    }
    case "moveNodes": {
      if (!Array.isArray(args.nodeIds) || args.nodeIds.length === 0 || args.nodeIds.length > MAX_DOC_NODES || args.nodeIds.some((id) => typeof id !== "string" || id.length === 0) || new Set(args.nodeIds).size !== args.nodeIds.length) {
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
      if (!Array.isArray(args.variables) || args.variables.length > MAX_DOC_NODES) {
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
      if (typeof args.question !== "string" || !args.question.trim() || args.question.length > MAX_QUESTION_LENGTH) {
        return { valid: false, error: "askUser: question is required" }
      }
      if (args.options !== undefined && (!stringArray(args.options) || args.options.length > MAX_QUESTION_OPTIONS || args.options.some((option) => !option.trim() || option.length > MAX_QUESTION_OPTION_LENGTH))) {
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
  if (!Array.isArray(rawCalls) || rawCalls.length === 0 || rawCalls.length > MAX_TOOL_BATCH) {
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
    const rawId = candidate.toolCallId ?? candidate.id
    if (rawId !== undefined && (typeof rawId !== "string" || rawId.length === 0 || rawId.length > MAX_TOOL_ID_LENGTH)) {
      return { valid: false, error: `Invalid tool call ID at index ${i}` }
    }
    const id = rawId ?? `call_${i}`
    if (callIds.has(id)) return { valid: false, error: `Duplicate tool call ID: ${id}` }
    callIds.add(id)
    const rawName = candidate.toolName ?? candidate.name
    if (typeof rawName !== "string" || rawName.length === 0 || rawName.length > MAX_TOOL_NAME_LENGTH) {
      return { valid: false, error: `Missing tool name at index ${i}` }
    }
    const name = rawName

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
export function applyAgentResume(session: Pick<Session, "messages">, input: AgentResumeInput): boolean {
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
      const output = objectRecord(part.output)
      const previousValue = objectRecord(output?.value) ?? {}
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

function stateFor(session: ToolExecutionSession, selectedContent?: DocumentContent): ToolResult["state"] {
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

function result(name: string, session: ToolExecutionSession, operation?: Operation): ToolResult {
  return { toolName: name, success: true, operation, state: stateFor(session) }
}

export function executeTool(
  name: string,
  args: Record<string, unknown> | null | undefined,
  session: ToolExecutionSession,
  initialContent: string,
  options?: { signal?: AbortSignal; authorization?: ToolAuthorizationPolicy },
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
          if (bytes + nodeBytes > MAX_READ_DOCUMENT_BYTES) {
            return {
              toolName: name,
              success: false,
              error: `readDocument: node ${node.id} exceeds the ${MAX_READ_DOCUMENT_BYTES}-byte response limit; request a smaller node or use its manifest entry`,
            }
          }
          nodes.push(node)
          bytes += nodeBytes
        }
        return { ...result(name, session), state: stateFor(session, nodes) }
      }
      case "insertNodes": {
        const generated = generateDocumentOperation(name, input, session, options?.authorization)
        if (!generated.success) return { toolName: name, success: false, error: generated.error }
        const applied = applyDocumentOperation(session, generated.operation)
        if (!applied.success) return { toolName: name, success: false, error: applied.error }
        Object.assign(session, applied.state)
        return result(name, session, generated.operation)
      }
      case "replaceNode": {
        const generated = generateDocumentOperation(name, input, session, options?.authorization)
        if (!generated.success) return { toolName: name, success: false, error: generated.error }
        const applied = applyDocumentOperation(session, generated.operation)
        if (!applied.success) return { toolName: name, success: false, error: applied.error }
        Object.assign(session, applied.state)
        return result(name, session, generated.operation)
      }
      case "removeNodes": {
        const generated = generateDocumentOperation(name, input, session, options?.authorization)
        if (!generated.success) return { toolName: name, success: false, error: generated.error }
        const applied = applyDocumentOperation(session, generated.operation)
        if (!applied.success) return { toolName: name, success: false, error: applied.error }
        Object.assign(session, applied.state)
        return result(name, session, generated.operation)
      }
      case "moveNodes": {
        const generated = generateDocumentOperation(name, input, session, options?.authorization)
        if (!generated.success) return { toolName: name, success: false, error: generated.error }
        const applied = applyDocumentOperation(session, generated.operation)
        if (!applied.success) return { toolName: name, success: false, error: applied.error }
        Object.assign(session, applied.state)
        return result(name, session, generated.operation)
      }
      case "setTitle": {
        const generated = generateDocumentOperation(name, input, session, options?.authorization)
        if (!generated.success) return { toolName: name, success: false, error: generated.error }
        const applied = applyDocumentOperation(session, generated.operation)
        if (!applied.success) return { toolName: name, success: false, error: applied.error }
        Object.assign(session, applied.state)
        return result(name, session, generated.operation)
      }
      case "setPublishing": {
        const generated = generateDocumentOperation(name, input, session, options?.authorization)
        if (!generated.success) return { toolName: name, success: false, error: generated.error }
        const applied = applyDocumentOperation(session, generated.operation)
        if (!applied.success) return { toolName: name, success: false, error: applied.error }
        Object.assign(session, applied.state)
        return result(name, session, generated.operation)
      }
      case "setVariables": {
        const generated = generateDocumentOperation(name, input, session, options?.authorization)
        if (!generated.success) return { toolName: name, success: false, error: generated.error }
        const applied = applyDocumentOperation(session, generated.operation)
        if (!applied.success) return { toolName: name, success: false, error: applied.error }
        Object.assign(session, applied.state)
        return result(name, session, generated.operation)
      }
      case "selectTemplate": {
        const generated = generateDocumentOperation(name, input, session, options?.authorization)
        if (!generated.success) return { toolName: name, success: false, error: generated.error }
        const applied = applyDocumentOperation(session, generated.operation)
        if (!applied.success) return { toolName: name, success: false, error: applied.error }
        Object.assign(session, applied.state)
        return result(name, session, generated.operation)
      }
      case "compileDocument":
        return result(name, session, { type: name })
      case "showChanges": {
        let beforeValue: unknown
        try {
          beforeValue = JSON.parse(initialContent) as unknown
        } catch {
          return { toolName: name, success: false, error: "showChanges: initial document snapshot is not valid JSON" }
        }
        const validatedBefore = validateAgentContent(beforeValue)
        if (!validatedBefore.success) {
          return { toolName: name, success: false, error: `showChanges: initial document snapshot is invalid: ${validatedBefore.message}` }
        }
        const before = validatedBefore.data
        const beforeById = new Map(before.map((node, index) => [node.id, { node, index }] as const))
        const afterIds = new Set(session.content.map((node) => node.id))
        const changedNodeIds = session.content
          .filter((node, index) => {
            const previous = beforeById.get(node.id)
            return !previous || previous.index !== index || JSON.stringify(previous.node) !== JSON.stringify(node)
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
