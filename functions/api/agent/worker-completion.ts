import type { Env } from "./types"
import { finishAgentTurn } from "./turns"
import type { AgentSseWriter } from "./stream"
import { saveProviderContext, saveStagedSnapshot, type ProviderContextPayload, type StagedSnapshotPayload } from "./artifact-store"
import { summarizeDocumentDiff } from "./integrity"

interface CompleteTurnInput {
  env: Env
  userId: string
  sessionId: string
  turnId: string
  leaseId: string
  baseDraftVersion: number
  stagedSnapshot: StagedSnapshotPayload
  providerMessages: ProviderContextPayload
  writer: AgentSseWriter
  modelMessage: string
}

/** Persist the final artifacts and terminal row as one named worker action. */
export async function completeAgentTurn(input: CompleteTurnInput): Promise<boolean> {
  const { stagedSnapshot, modelMessage } = input
  const actualDiff = summarizeDocumentDiff(
    {
      content: stagedSnapshot.initialContent ?? stagedSnapshot.content,
      title: stagedSnapshot.initialTitle ?? stagedSnapshot.title,
      publishing: stagedSnapshot.initialPublishing ?? stagedSnapshot.publishing,
      variables: stagedSnapshot.initialVariables ?? stagedSnapshot.variables,
    },
    {
      content: stagedSnapshot.content,
      title: stagedSnapshot.title,
      publishing: stagedSnapshot.publishing,
      variables: stagedSnapshot.variables,
    },
  )
  const message = actualDiff.changed
    ? `${modelMessage}\n\nVerified changes: ${actualDiff.summary}`
    : /^no document changes were applied\b/i.test(modelMessage.trim())
      ? modelMessage
      : `No document changes were applied. ${modelMessage}`

  const checkpointKey = await saveStagedSnapshot(
    input.env.DATA_BUCKET,
    input.userId,
    input.sessionId,
    input.turnId,
    stagedSnapshot,
  )
  const providerContextKey = await saveProviderContext(
    input.env.DATA_BUCKET,
    input.userId,
    input.sessionId,
    input.turnId,
    input.providerMessages,
  )

  const finished = await finishAgentTurn(input.env.DB, {
    userId: input.userId,
    sessionId: input.sessionId,
    turnId: input.turnId,
    leaseId: input.leaseId,
    status: "completed",
    lastEventId: input.writer.lastEventId + 1,
    r2CheckpointKey: checkpointKey,
    checkpointVersion: input.baseDraftVersion,
    checkpointDigest: stagedSnapshot.digest,
    finalAssistantMessage: {
      id: crypto.randomUUID(),
      displayKind: "text",
      content: message,
    },
    providerContextRef: providerContextKey,
  })
  if (!finished) return false

  await input.writer.sendEvent("turn_finished", {
    outcome: "completed",
    message,
    snapshot: { version: input.baseDraftVersion, digest: stagedSnapshot.digest },
  })
  await input.writer.close()
  return true
}
