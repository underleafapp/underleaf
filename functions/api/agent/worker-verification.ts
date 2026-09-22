import type { Env } from "./types"
import type { Logger } from "../utils/logger"
import type { ModelCandidate } from "./candidate-policy"
import type { StagedSnapshotPayload } from "./artifact-store"
import { verifyDocumentState } from "./model"
import { buildDocumentManifest } from "./messages"
import { diffForSnapshot } from "./snapshot-state"

interface VerifyStagedCompletionInput {
  candidate?: ModelCandidate
  env: Env
  userRequest: string
  snapshot: StagedSnapshotPayload
  turnId: string
  logger: Logger
  emitActivity: (kind: string, message: string) => Promise<void>
}

export interface VerifyStagedCompletionResult {
  error?: string
  tokens: number
}

/** Semantic completion critic. Provider failures intentionally fail open. */
export async function verifyStagedCompletion(
  input: VerifyStagedCompletionInput,
): Promise<VerifyStagedCompletionResult> {
  const apiKey = input.candidate?.apiKeys[0]
  if (!input.candidate || !apiKey || !input.userRequest.trim()) return { tokens: 0 }
  await input.emitActivity("status", "Verifying the staged document...").catch(() => undefined)
  let tokens = 0
  try {
    const verification = await verifyDocumentState(
      input.candidate.provider,
      input.env,
      input.userRequest,
      diffForSnapshot(input.snapshot).summary,
      buildDocumentManifest(input.snapshot.content),
      apiKey,
      undefined,
      (usedTokens) => { tokens += usedTokens },
    )
    if (verification.ok) return { tokens }
    const issues = verification.issues.join("; ") || "The final document did not satisfy the request."
    return { tokens, error: `Final document verification failed: ${issues}` }
  } catch (error) {
    input.logger.warn("[agent worker] final document critic failed open", {
      turnId: input.turnId,
      error: error instanceof Error ? error.message : String(error),
    })
    return { tokens }
  }
}
