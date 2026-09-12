import type { Env } from "./types"
import { setAgentTurnWaiting } from "./turns"
import type { AgentSseWriter } from "./stream"
import { saveProviderContext, saveStagedSnapshot, type ProviderContextPayload, type StagedSnapshotPayload } from "./artifact-store"

interface WaitingTurnBase {
  env: Env
  userId: string
  sessionId: string
  turnId: string
  leaseId: string
  baseDraftVersion: number
  stagedSnapshot: StagedSnapshotPayload
  providerMessages: ProviderContextPayload
  writer: AgentSseWriter
}

export interface AskUserArgs {
  questionId?: unknown
  question?: unknown
  options?: unknown
}

export interface WaitTransitionResult {
  transitioned: boolean
  resumeToken?: string
}

/** Persist the exact state needed to answer a model-generated question. */
export async function waitForUser(
  input: WaitingTurnBase,
  args: AskUserArgs,
): Promise<WaitTransitionResult> {
  const questionId = typeof args.questionId === "string" && args.questionId.length > 0
    ? args.questionId
    : crypto.randomUUID()
  const question = String(args.question ?? "")
  const options = Array.isArray(args.options) ? args.options.filter((option): option is string => typeof option === "string") : undefined
  const resumeToken = crypto.randomUUID()
  const checkpointKey = await saveStagedSnapshot(input.env.DATA_BUCKET, input.userId, input.sessionId, input.turnId, input.stagedSnapshot)
  await saveProviderContext(input.env.DATA_BUCKET, input.userId, input.sessionId, input.turnId, input.providerMessages)
  const waitingSet = await setAgentTurnWaiting(input.env.DB, {
    userId: input.userId,
    sessionId: input.sessionId,
    turnId: input.turnId,
    leaseId: input.leaseId,
    status: "waiting_user",
    resumeToken,
    resumeKind: "answer",
    resumePayload: { questionId, question, options },
    lastEventId: input.writer.lastEventId + 2,
    r2CheckpointKey: checkpointKey,
    checkpointVersion: input.baseDraftVersion,
    checkpointDigest: input.stagedSnapshot.digest,
    questionTranscript: {
      id: crypto.randomUUID(),
      content: JSON.stringify({ questionId, question, options }),
    },
  })
  if (!waitingSet) return { transitioned: false }

  await input.writer.sendEvent("question", { questionId, question, options, resumeToken })
  await input.writer.sendEvent("turn_finished", {
    outcome: "waiting_user",
    snapshot: { version: input.baseDraftVersion, digest: input.stagedSnapshot.digest },
  })
  await input.writer.close()
  return { transitioned: true, resumeToken }
}

/** Persist the checkpoint while the browser compiles the staged document. */
export async function waitForCompile(
  input: WaitingTurnBase,
  attempt: number,
): Promise<WaitTransitionResult> {
  const resumeToken = crypto.randomUUID()
  const checkpointKey = await saveStagedSnapshot(input.env.DATA_BUCKET, input.userId, input.sessionId, input.turnId, input.stagedSnapshot)
  await saveProviderContext(input.env.DATA_BUCKET, input.userId, input.sessionId, input.turnId, input.providerMessages)
  const waitingSet = await setAgentTurnWaiting(input.env.DB, {
    userId: input.userId,
    sessionId: input.sessionId,
    turnId: input.turnId,
    leaseId: input.leaseId,
    status: "waiting_compile",
    resumeToken,
    resumeKind: "compile_result",
    resumePayload: { attempt },
    lastEventId: input.writer.lastEventId + 2,
    r2CheckpointKey: checkpointKey,
    checkpointVersion: input.baseDraftVersion,
    checkpointDigest: input.stagedSnapshot.digest,
  })
  if (!waitingSet) return { transitioned: false }

  await input.writer.sendEvent("compile_requested", {
    resumeToken,
    attempt,
    snapshot: { version: input.baseDraftVersion, digest: input.stagedSnapshot.digest },
  })
  await input.writer.sendEvent("turn_finished", {
    outcome: "waiting_compile",
    snapshot: { version: input.baseDraftVersion, digest: input.stagedSnapshot.digest },
  })
  await input.writer.close()
  return { transitioned: true, resumeToken }
}

/** Offer a bounded continuation after the worker step budget is exhausted. */
export async function waitForContinuation(
  input: WaitingTurnBase,
): Promise<WaitTransitionResult> {
  const resumeToken = crypto.randomUUID()
  const checkpointKey = await saveStagedSnapshot(input.env.DATA_BUCKET, input.userId, input.sessionId, input.turnId, input.stagedSnapshot)
  await saveProviderContext(input.env.DATA_BUCKET, input.userId, input.sessionId, input.turnId, input.providerMessages)
  const waitingSet = await setAgentTurnWaiting(input.env.DB, {
    userId: input.userId,
    sessionId: input.sessionId,
    turnId: input.turnId,
    leaseId: input.leaseId,
    status: "waiting_continue",
    lastEventId: input.writer.lastEventId + 2,
    resumeToken,
    resumeKind: "continue",
    r2CheckpointKey: checkpointKey,
    checkpointVersion: input.baseDraftVersion,
    checkpointDigest: input.stagedSnapshot.digest,
  })
  if (!waitingSet) return { transitioned: false }

  await input.writer.sendEvent("continuation_available", {
    resumeToken,
    reason: "step_limit",
    expiresAt: Date.now() + 600_000,
  })
  await input.writer.sendEvent("turn_finished", {
    outcome: "waiting_continue",
    snapshot: { version: input.baseDraftVersion, digest: input.stagedSnapshot.digest },
  })
  await input.writer.close()
  return { transitioned: true, resumeToken }
}
