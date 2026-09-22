import type { Env } from "./types"
import { claimPendingSteers, persistClaimedSteersAndMarkApplied } from "./steering"
import type { AgentSseWriter } from "./stream"
import type { ProviderContextPayload } from "./artifact-store"
import type { AgentMessagePart } from "./model-types"

/** Apply accepted steering messages at a worker boundary and acknowledge them. */
export async function applyPendingSteersToWorker(
  env: Env,
  userId: string,
  sessionId: string,
  turnId: string,
  providerMessages: ProviderContextPayload,
  writer: AgentSseWriter,
): Promise<boolean> {
  const steers = await claimPendingSteers(env.DB, userId, sessionId, turnId)
  if (steers.length === 0) return false

  const pendingProviderMessages: ProviderContextPayload = []
  for (const steer of steers) {
    const steerParts: AgentMessagePart[] = [{ type: "text", text: steer.input }]
    for (const attachment of steer.attachments) {
      steerParts.push({
        type: attachment.contentType.startsWith("image/") ? "image_ref" : "file_ref",
        url: attachment.url,
        contentType: attachment.contentType,
        filename: attachment.filename,
      })
    }

    pendingProviderMessages.push({
      id: steer.id,
      turnId,
      role: "user",
      content: steerParts.length === 1 && steerParts[0]?.type === "text" ? steer.input : steerParts,
      createdAt: Date.now(),
    })
  }

  await persistClaimedSteersAndMarkApplied(env.DB, userId, sessionId, turnId, steers)
  providerMessages.push(...pendingProviderMessages)
  for (const steer of steers) {
    await writer.sendEvent("steer_applied", {
      steerId: steer.id,
      clientMessageId: steer.clientMessageId,
      message: steer.input,
    })
  }
  return true
}
