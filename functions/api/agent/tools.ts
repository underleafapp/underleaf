import { computeAgentDocumentDigest, validateAgentContent, validateAgentState } from "./document"
import { buildDocumentManifest } from "./messages"
import { DOCUMENT_MUTATION_TOOL_NAMES } from "./tool-definitions"
import { validateSingleToolArgs } from "./tool-validation"
import { applyDocumentOperation, generateDocumentOperation, type ToolAuthorizationPolicy } from "./tool-operations"
import { AGENT_SKILL_CATALOG, getAgentSkill, MAX_AGENT_SKILL_INSTRUCTIONS_CHARS } from "../../../src/contracts/agent/skills"
import { readCuratedSkillInstructions } from "./curated-skill-instructions"
import type { DocumentContent, PublishingSettings, Session, VariableDefinition } from "./types"

export { CONTROL_TOOL_NAMES, TOOL_DEFINITIONS } from "./tool-definitions"
export { applyAgentResume, type AgentResumeInput } from "./tool-resume"
export {
  validateSingleToolArgs,
  validateToolBatch,
  type ParsedToolCall,
  type ValidateToolBatchResult,
} from "./tool-validation"

const MAX_READ_DOCUMENT_BYTES = 64_000
const MAX_READ_DOCUMENT_NODES = 20
const textEncoder = new TextEncoder()

type Operation = Record<string, unknown>

export type ToolExecutionSession = Pick<Session, "content" | "title" | "publishing" | "variables"> & {
  status: Session["status"]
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

interface ExecuteToolOptions {
  signal?: AbortSignal
  authorization?: ToolAuthorizationPolicy
}

function stateFor(session: ToolExecutionSession, content?: DocumentContent): ToolResult["state"] {
  const variables = session.variables ?? []
  return {
    ...(content ? { content } : {}),
    documentManifest: buildDocumentManifest(session.content),
    title: session.title,
    publishing: session.publishing,
    variables,
    documentDigest: computeAgentDocumentDigest({
      content: session.content,
      title: session.title,
      publishing: session.publishing,
      variables,
    }),
  }
}

function succeeded(name: string, session: ToolExecutionSession, operation?: Operation): ToolResult {
  return { toolName: name, success: true, operation, state: stateFor(session) }
}

function failed(name: string, error: string): ToolResult {
  return { toolName: name, success: false, error }
}

function executeMutation(
  name: string,
  input: Record<string, unknown>,
  session: ToolExecutionSession,
  authorization?: ToolAuthorizationPolicy,
): ToolResult {
  const generated = generateDocumentOperation(name, input, session, authorization)
  if (!generated.success) return failed(name, generated.error)
  const applied = applyDocumentOperation(session, generated.operation)
  if (!applied.success) return failed(name, applied.error)
  Object.assign(session, applied.state)
  return succeeded(name, session, generated.operation)
}

function readDocument(input: Record<string, unknown>, session: ToolExecutionSession): ToolResult {
  const ids = Array.isArray(input.ids)
    ? new Set(input.ids.filter((id): id is string => typeof id === "string"))
    : new Set<string>()
  const offset = Number.isInteger(input.offset) && (input.offset as number) >= 0 ? input.offset as number : 0
  const requestedLimit = Number.isInteger(input.limit) && (input.limit as number) > 0
    ? input.limit as number
    : MAX_READ_DOCUMENT_NODES
  const limit = Math.min(requestedLimit, MAX_READ_DOCUMENT_NODES)
  const candidates = ids.size > 0
    ? session.content.filter((node) => ids.has(node.id)).slice(0, limit)
    : session.content.slice(offset, offset + limit)
  const nodes: DocumentContent[number][] = []
  let bytes = 2
  for (const node of candidates) {
    const nodeBytes = textEncoder.encode(JSON.stringify(node)).byteLength + 1
    if (bytes + nodeBytes > MAX_READ_DOCUMENT_BYTES) {
      return failed(
        "readDocument",
        `readDocument: node ${node.id} exceeds the ${MAX_READ_DOCUMENT_BYTES}-byte response limit; request a smaller node or use its manifest entry`,
      )
    }
    nodes.push(node)
    bytes += nodeBytes
  }
  return { ...succeeded("readDocument", session), state: stateFor(session, nodes as DocumentContent) }
}

function parseInitialContent(initialContent: string): { content: DocumentContent } | { error: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(initialContent) as unknown
  } catch {
    return { error: "showChanges: initial document snapshot is not valid JSON" }
  }
  const validated = validateAgentContent(parsed)
  return validated.success
    ? { content: validated.data }
    : { error: `showChanges: initial document snapshot is invalid: ${validated.message}` }
}

function changedNodeIds(before: DocumentContent, after: DocumentContent): string[] {
  const beforeById = new Map(before.map((node, index) => [node.id, { node, index }] as const))
  const afterIds = new Set(after.map((node) => node.id))
  const changed = after
    .filter((node, index) => {
      const previous = beforeById.get(node.id)
      return !previous || previous.index !== index || JSON.stringify(previous.node) !== JSON.stringify(node)
    })
    .map((node) => node.id)
  for (const id of beforeById.keys()) if (!afterIds.has(id)) changed.push(id)
  return [...new Set(changed)]
}

function showChanges(session: ToolExecutionSession, initialContent: string): ToolResult {
  const initial = parseInitialContent(initialContent)
  if ("error" in initial) return failed("showChanges", initial.error)
  return {
    ...succeeded("showChanges", session),
    operation: {
      type: "showChanges",
      beforeNodeCount: initial.content.length,
      afterNodeCount: session.content.length,
      changedNodeIds: changedNodeIds(initial.content, session.content),
    },
  }
}

function executeControl(
  name: "askUser" | "compileDocument" | "complete",
  input: Record<string, unknown>,
  session: ToolExecutionSession,
): ToolResult {
  if (name === "askUser") session.status = "waiting"
  if (name === "complete") session.status = "complete"
  return succeeded(name, session, { type: name, ...input })
}

function executeSkillTool(name: "listSkills" | "readSkill", input: Record<string, unknown>): ToolResult {
  const validation = validateSingleToolArgs(name, input)
  if (!validation.valid) return failed(name, validation.error ?? `Invalid arguments for ${name}`)
  if (name === "listSkills") {
    return {
      toolName: name,
      success: true,
      operation: { type: name, skills: AGENT_SKILL_CATALOG },
    }
  }

  const skillId = typeof input.skillId === "string" ? input.skillId : ""
  const skill = getAgentSkill(skillId)
  if (!skill) return failed(name, `Unknown skill: ${skillId}`)
  const instructions = readCuratedSkillInstructions(skill.id)
  if (!instructions || instructions.length > MAX_AGENT_SKILL_INSTRUCTIONS_CHARS) {
    return failed(name, `Skill instructions for ${skill.id} are unavailable or exceed the response limit`)
  }
  return {
    toolName: name,
    success: true,
    operation: { type: name, skillId: skill.id, version: skill.version, instructions },
  }
}

export function executeTool(
  name: string,
  args: Record<string, unknown> | null | undefined,
  session: ToolExecutionSession,
  initialContent: string,
  options: ExecuteToolOptions = {},
): ToolResult {
  const input = args ?? {}
  try {
    if (options.signal?.aborted) return failed(name, "AGENT_ABORTED")
    const initialState = validateAgentState({
      content: session.content,
      title: session.title,
      publishing: session.publishing,
      variables: session.variables ?? [],
    })
    if (!initialState.success) return failed(name, `Session contains invalid V2 state: ${initialState.message}`)
    session.variables = initialState.data.variables

    if (DOCUMENT_MUTATION_TOOL_NAMES.has(name)) {
      return executeMutation(name, input, session, options.authorization)
    }
    switch (name) {
      case "readDocument":
        return readDocument(input, session)
      case "showChanges":
        return showChanges(session, initialContent)
      case "listSkills":
      case "readSkill":
        return executeSkillTool(name, input)
      case "askUser":
      case "compileDocument":
      case "complete":
        return executeControl(name, input, session)
      default:
        return failed(name, `Unsupported agent operation: ${name}`)
    }
  } catch (error) {
    return failed(name, error instanceof Error ? error.message : "Invalid operation")
  }
}
