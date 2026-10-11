import { MAX_DOC_NODES, MAX_NODE_DATA, serializedSize } from "../utils/limits"
import { getAgentSkill, MAX_AGENT_SKILL_ID_LENGTH } from "../../../src/contracts/agent/skills"
import { CONTROL_TOOL_NAMES } from "./tool-definitions"

const MAX_TOOL_BATCH = 32
const MAX_TOOL_ID_LENGTH = 200
const MAX_TOOL_NAME_LENGTH = 100
const MAX_QUESTION_LENGTH = 10_000
const MAX_QUESTION_OPTIONS = 20
const MAX_QUESTION_OPTION_LENGTH = 500
const MAX_DOCUMENT_READ_ITEMS = 20

type ToolArgs = Record<string, unknown>
type ArgsValidator = (args: ToolArgs) => string | null

export interface ParsedToolCall {
  toolCallId: string
  name: string
  args: ToolArgs
}

export interface ValidateToolBatchResult {
  valid: boolean
  error?: string
  calls?: ParsedToolCall[]
}

function objectRecord(value: unknown): ToolArgs | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as ToolArgs : null
}

function stringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string")
}

function nonEmptyUniqueStrings(value: unknown, maxItems = MAX_DOC_NODES): value is string[] {
  return stringArray(value)
    && value.length > 0
    && value.length <= maxItems
    && value.every(Boolean)
    && new Set(value).size === value.length
}

function optionalAnchor(args: ToolArgs, operation: string): string | null {
  for (const key of ["beforeId", "afterId"] as const) {
    if (args[key] !== undefined && (typeof args[key] !== "string" || !args[key])) {
      return `${operation}: ${key} must be a string`
    }
  }
  return args.beforeId && args.afterId ? `${operation}: provide beforeId or afterId, not both` : null
}

function plateNode(value: unknown): ToolArgs | null {
  const node = objectRecord(value)
  return node
    && typeof node.id === "string"
    && node.id.length > 0
    && typeof node.type === "string"
    && Array.isArray(node.children)
    && serializedSize(node) <= MAX_NODE_DATA
    ? node
    : null
}

const TOOL_ARG_VALIDATORS: Readonly<Record<string, ArgsValidator>> = {
  readDocument: (args) => {
    if (args.ids !== undefined && (!stringArray(args.ids) || args.ids.length > MAX_DOCUMENT_READ_ITEMS || args.ids.some((id) => !id))) {
      return "readDocument: ids must be an array of strings"
    }
    if (args.offset !== undefined && (!Number.isInteger(args.offset) || (args.offset as number) < 0 || (args.offset as number) > MAX_DOC_NODES)) {
      return "readDocument: offset must be a non-negative integer"
    }
    if (args.limit !== undefined && (!Number.isInteger(args.limit) || (args.limit as number) < 1 || (args.limit as number) > MAX_DOCUMENT_READ_ITEMS)) {
      return "readDocument: limit must be a positive integer"
    }
    return null
  },
  insertNodes: (args) => {
    if (!Array.isArray(args.nodes) || args.nodes.length === 0 || args.nodes.length > MAX_DOC_NODES) {
      return "insertNodes: nodes must be a non-empty array of Plate nodes"
    }
    if (args.nodes.some((node) => !plateNode(node))) {
      return "insertNodes: each node must have id, type, and children"
    }
    return optionalAnchor(args, "insertNodes")
  },
  replaceNode: (args) => {
    if (typeof args.nodeId !== "string" || !args.nodeId) return "replaceNode: nodeId is required"
    const node = plateNode(args.node)
    return node?.id === args.nodeId
      ? null
      : "replaceNode: node must be an object with matching id, type, and children"
  },
  removeNodes: (args) => nonEmptyUniqueStrings(args.nodeIds)
    ? null
    : "removeNodes: nodeIds must be a non-empty array of strings",
  moveNodes: (args) => {
    if (!nonEmptyUniqueStrings(args.nodeIds)) return "moveNodes: nodeIds must be a non-empty array of strings"
    return optionalAnchor(args, "moveNodes")
  },
  setTitle: (args) => typeof args.title === "string" && args.title.length <= 500
    ? null
    : "setTitle: title must be a string up to 500 characters",
  setPublishing: (args) => objectRecord(args.publishing)
    ? null
    : "setPublishing: publishing must be an object",
  setVariables: (args) => Array.isArray(args.variables) && args.variables.length <= MAX_DOC_NODES
    ? null
    : "setVariables: variables must be an array of {key, value} objects",
  selectTemplate: (args) => typeof args.templateId === "string" && !!args.templateId
    ? null
    : "selectTemplate: templateId must be a string",
  listSkills: (args) => Object.keys(args).length === 0
    ? null
    : "listSkills: does not accept arguments",
  readSkill: (args) => {
    if (typeof args.skillId !== "string" || !args.skillId) return "readSkill: skillId is required"
    if (args.skillId.length > MAX_AGENT_SKILL_ID_LENGTH) return "readSkill: skillId is too long"
    if (Object.keys(args).some((key) => key !== "skillId")) return "readSkill: accepts only skillId"
    return getAgentSkill(args.skillId) ? null : `Unknown skill: ${args.skillId}`
  },
  showChanges: () => null,
  compileDocument: () => null,
  askUser: (args) => {
    if (typeof args.question !== "string" || !args.question.trim() || args.question.length > MAX_QUESTION_LENGTH) {
      return "askUser: question is required"
    }
    if (args.options !== undefined && (
      !stringArray(args.options)
      || args.options.length > MAX_QUESTION_OPTIONS
      || args.options.some((option) => !option.trim() || option.length > MAX_QUESTION_OPTION_LENGTH)
    )) return "askUser: options must be an array of strings"
    return null
  },
  complete: (args) => {
    if (!stringArray(args.changesMade)) return "complete: changesMade must be an array of strings"
    if (typeof args.validation !== "string") return "complete: validation must be a string"
    return typeof args.message === "string" && !!args.message.trim() ? null : "complete: message is required"
  },
}

export function validateSingleToolArgs(name: string, args: ToolArgs): { valid: boolean; error?: string } {
  const validator = Object.hasOwn(TOOL_ARG_VALIDATORS, name) ? TOOL_ARG_VALIDATORS[name] : undefined
  const error = validator ? validator(args) : `Unknown tool: ${name}`
  return error ? { valid: false, error } : { valid: true }
}

function parseToolCall(raw: unknown, index: number, usedIds: Set<string>): ParsedToolCall | string {
  const candidate = objectRecord(raw)
  if (!candidate) return `Invalid tool call format at index ${index}`

  const rawId = candidate.toolCallId ?? candidate.id
  if (rawId !== undefined && (typeof rawId !== "string" || !rawId || rawId.length > MAX_TOOL_ID_LENGTH)) {
    return `Invalid tool call ID at index ${index}`
  }
  const toolCallId = rawId ?? `call_${index}`
  if (usedIds.has(toolCallId)) return `Duplicate tool call ID: ${toolCallId}`

  const rawName = candidate.toolName ?? candidate.name
  if (typeof rawName !== "string" || !rawName || rawName.length > MAX_TOOL_NAME_LENGTH) {
    return `Missing tool name at index ${index}`
  }
  const rawArgs = candidate.input ?? candidate.args ?? candidate.parameters ?? {}
  const args = objectRecord(rawArgs)
  if (!args) return `Tool arguments for ${rawName} must be an object`

  const validation = validateSingleToolArgs(rawName, args)
  if (!validation.valid) return validation.error ?? `Invalid arguments for ${rawName}`
  usedIds.add(toolCallId)
  return { toolCallId, name: rawName, args }
}

export function validateToolBatch(rawCalls: unknown[]): ValidateToolBatchResult {
  if (!Array.isArray(rawCalls) || rawCalls.length === 0 || rawCalls.length > MAX_TOOL_BATCH) {
    return { valid: false, error: "No tool calls in batch" }
  }

  const calls: ParsedToolCall[] = []
  const callIds = new Set<string>()
  for (let index = 0; index < rawCalls.length; index++) {
    const parsed = parseToolCall(rawCalls[index], index, callIds)
    if (typeof parsed === "string") return { valid: false, error: parsed }
    calls.push(parsed)
  }

  const controlIndexes = calls
    .map((call, index) => CONTROL_TOOL_NAMES.has(call.name) ? index : -1)
    .filter((index) => index >= 0)
  if (controlIndexes.length > 1) {
    return {
      valid: false,
      error: `Multiple control tool calls found (${controlIndexes.length}). Only at most one control tool (askUser, compileDocument, or complete) is permitted per turn step, and it must be the final tool call.`,
    }
  }
  const controlIndex = controlIndexes[0]
  if (controlIndex !== undefined && controlIndex !== calls.length - 1) {
    return { valid: false, error: `Control tool call "${calls[controlIndex].name}" must be the last tool call in the batch.` }
  }
  return { valid: true, calls }
}
