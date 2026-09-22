import type { Env } from "./types"
import { applyAgentResume, type AgentResumeInput } from "./tools"
import { computeAgentDocumentDigest, validateAgentState } from "./document"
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
  | {
      ok: false
      code: "STAGED_SNAPSHOT_NOT_FOUND" | "INVALID_DOCUMENT_STATE" | "PROVIDER_CONTEXT_NOT_FOUND" | "PROVIDER_CONTEXT_INVALID"
      message: string
      diagnostic?: string
    }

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
      message: "Recovered staged document state is invalid.",
      diagnostic: validatedSnapshot.message,
    }
  }

  const initialState = validateAgentState({
    content: snapshot.initialContent ?? snapshot.content,
    title: snapshot.initialTitle ?? snapshot.title,
    publishing: snapshot.initialPublishing ?? snapshot.publishing,
    variables: snapshot.initialVariables ?? snapshot.variables,
  })
  if (!initialState.success) {
    return {
      ok: false,
      code: "INVALID_DOCUMENT_STATE",
      message: "Recovered initial document state is invalid.",
      diagnostic: initialState.message,
    }
  }
  const currentDigest = computeAgentDocumentDigest(validatedSnapshot.data)
  if (currentDigest !== snapshot.digest) {
    return {
      ok: false,
      code: "INVALID_DOCUMENT_STATE",
      message: "Recovered staged snapshot digest does not match its document state.",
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

  const resumeSession: Parameters<typeof applyAgentResume>[0] = { messages: providerMessages }
  if (!applyAgentResume(resumeSession, input.resumeInput)) {
    return {
      ok: false,
      code: "PROVIDER_CONTEXT_INVALID",
      message: "Recovered provider context has no matching tool call for this resume request.",
    }
  }
  const resumedSnapshot = input.resumeInput.type === "compile_result"
    ? { ...snapshot, compiledDigest: input.resumeInput.ok ? snapshot.digest : undefined }
    : snapshot

  return {
    ok: true,
    snapshot: resumedSnapshot,
    providerMessages: resumeSession.messages,
    userRequest: input.userPrompt || snapshot.userRequest || "",
  }
}
