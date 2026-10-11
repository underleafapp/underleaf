import type { AgentMessagePart } from "./model-types"
import type { ParsedToolCall, ToolExecutionSession, ToolResult } from "./tools"
import { executeTool } from "./tools"
import { computeAgentDocumentDigest, validateAgentState } from "./document"
import { hasExplicitNoChangeOutcome, isLikelyMutationRequest } from "./integrity"
import { saveStagedSnapshot, type StagedSnapshotPayload } from "./artifact-store"
import { agentToolActivityMessage } from "./worker-activity"

export type ControlCall = {
  type: "askUser" | "compileDocument" | "complete"
  call: ParsedToolCall
}

interface ExecuteToolBatchInput {
  calls: ParsedToolCall[]
  snapshot: StagedSnapshotPayload
  baseDraftVersion: number
  baseDraftDigest: string
  userRequest: string
  bucket: R2Bucket | undefined
  userId: string
  sessionId: string
  turnId: string
  emitActivity: (kind: string, message: string) => Promise<void>
}

export interface ExecuteToolBatchResult {
  snapshot: StagedSnapshotPayload
  toolResults: AgentMessagePart[]
  controlCall: ControlCall | null
}

function completionError(
  call: ParsedToolCall,
  session: ToolExecutionSession,
  snapshot: StagedSnapshotPayload,
  baseDraftDigest: string,
  userRequest: string,
): string | null {
  if (call.name !== "complete") return null
  const digest = computeAgentDocumentDigest({
    content: session.content,
    title: session.title,
    publishing: session.publishing,
    variables: session.variables,
  })
  const initialDigest = snapshot.initialDigest ?? baseDraftDigest
  if (digest !== initialDigest && digest !== snapshot.compiledDigest) {
    return "Compile the edited document with compileDocument and fix any errors before calling complete."
  }
  if (digest !== initialDigest) return null
  const claimedChanges = Array.isArray(call.args.changesMade)
    && call.args.changesMade.some((item) => typeof item === "string" && item.trim().length > 0)
  if (claimedChanges) {
    return "complete claimed changes, but the staged document digest is unchanged. Retry the requested edit and only call complete after a successful mutation."
  }
  return isLikelyMutationRequest(userRequest) && !hasExplicitNoChangeOutcome(call.args)
    ? "complete would finish a mutation request with no document changes. Retry the edit, or explicitly state in validation/message that no change was necessary."
    : null
}

function failedResult(toolName: string, error: string): ToolResult {
  return { toolName, success: false, error }
}

function resultPart(call: ParsedToolCall, result: ToolResult): AgentMessagePart {
  return {
    type: "tool-result",
    toolCallId: call.toolCallId,
    toolName: call.name,
    output: {
      type: "json",
      value: result.success
        ? { ok: true, operation: result.operation, state: result.state }
        : { ok: false, error: result.error },
    },
  }
}

function controlCall(call: ParsedToolCall): ControlCall | null {
  return call.name === "askUser" || call.name === "compileDocument" || call.name === "complete"
    ? { type: call.name, call }
    : null
}

export async function executeAgentToolBatch(input: ExecuteToolBatchInput): Promise<ExecuteToolBatchResult> {
  const session: ToolExecutionSession = {
    content: structuredClone(input.snapshot.content),
    title: input.snapshot.title,
    publishing: structuredClone(input.snapshot.publishing),
    variables: structuredClone(input.snapshot.variables),
    status: "active",
  }
  const toolResults: AgentMessagePart[] = []
  let requestedControl: ControlCall | null = null
  let batchFailed = false

  for (const call of input.calls) {
    const guardError = batchFailed
      ? "An earlier operation in this batch failed. Read the document and retry the remaining operations."
      : completionError(call, session, input.snapshot, input.baseDraftDigest, input.userRequest)
    const result = guardError
      ? failedResult(call.name, guardError)
      : executeTool(
          call.name,
          call.args,
          session,
          JSON.stringify(input.snapshot.initialContent ?? input.snapshot.content),
        )
    if (!result.success) batchFailed = true
    toolResults.push(resultPart(call, result))
    if (!result.success) continue
    const requested = controlCall(call)
    requestedControl = requested ?? requestedControl
    if (!requested) {
      const isSkillRead = call.name === "listSkills" || call.name === "readSkill"
      await input.emitActivity(isSkillRead ? "skill" : "edit", agentToolActivityMessage(call.name))
    }
  }

  const validated = validateAgentState(session)
  if (!validated.success) {
    toolResults.push({
      type: "tool-result",
      toolCallId: "validation-error",
      toolName: "documentValidation",
      output: {
        type: "error",
        value: `Document validation failed: ${validated.message}. Edits from this step were reverted. Please fix the structure and try again.`,
      },
    })
    return { snapshot: input.snapshot, toolResults, controlCall: null }
  }

  const snapshot: StagedSnapshotPayload = {
    ...input.snapshot,
    ...validated.data,
    cloudVersion: input.baseDraftVersion,
    digest: computeAgentDocumentDigest(validated.data),
  }
  await saveStagedSnapshot(input.bucket, input.userId, input.sessionId, input.turnId, snapshot)
  return { snapshot, toolResults, controlCall: requestedControl }
}
