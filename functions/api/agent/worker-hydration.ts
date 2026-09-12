import type { Env } from "./types"
import { applyAgentResume, type AgentResumeInput } from "./tools"
import { validateAgentState } from "./document"
import { loadProviderContext, loadStagedSnapshot, type ProviderContextPayload, type StagedSnapshotPayload } from "./artifact-store"

export interface ResumeHydrationInput {
  env: Env
  userId: string
  sessionId: string
  turnId: string
  resumeInput: AgentResumeInput
  userPrompt?: string
}

export type ResumeHydrationResult =
  | { ok: true; snapshot: StagedSnapshotPayload; providerMessages: ProviderContextPayload; userRequest: string }
  | { ok: false; code: "STAGED_SNAPSHOT_NOT_FOUND" | "INVALID_DOCUMENT_STATE" | "PROVIDER_CONTEXT_NOT_FOUND"; message: string }

/** Load and validate the exact checkpoint/context pair consumed by a resume. */
export async function hydrateResumedExecution(
  input: ResumeHydrationInput,
): Promise<ResumeHydrationResult> {
  const snapshot = await loadStagedSnapshot(input.env.DATA_BUCKET, input.userId, input.sessionId, input.turnId)
  if (!snapshot) {
    return {
      ok: false,
      code: "STAGED_SNAPSHOT_NOT_FOUND",
      message: "Could not load staged snapshot to resume turn.",
    }
  }

  const validatedSnapshot = validateAgentState({
    content: snapshot.content,
    title: snapshot.title,
    publishing: snapshot.publishing,
    variables: snapshot.variables,
  })
  if (!validatedSnapshot.success) {
    return {
      ok: false,
      code: "INVALID_DOCUMENT_STATE",
      message: "Recovered staged snapshot failed validation: " + validatedSnapshot.message,
    }
  }

  const providerMessages = await loadProviderContext(
    input.env.DATA_BUCKET,
    input.userId,
    input.sessionId,
    input.turnId,
  )
  if (!providerMessages) {
    return {
      ok: false,
      code: "PROVIDER_CONTEXT_NOT_FOUND",
      message: "Could not load provider context to resume turn.",
    }
  }

  const resumeSession = { messages: providerMessages } as unknown as Parameters<typeof applyAgentResume>[0]
  if (!applyAgentResume(resumeSession, input.resumeInput)) {
    throw new Error("The saved provider context has no matching tool call for this resume request.")
  }
  const resumedSnapshot = input.resumeInput.type === "compile_result"
    ? { ...snapshot, compiledDigest: input.resumeInput.ok ? snapshot.digest : undefined }
    : snapshot

  return {
    ok: true,
    snapshot: resumedSnapshot,
    providerMessages: resumeSession.messages as unknown as ProviderContextPayload,
    userRequest: input.userPrompt || snapshot.userRequest || "",
  }
}
