import type { CanonicalAttachment, DocumentSnapshotV2 } from "../../../src/types/agent-protocol"
import { isDefaultTitle } from "../../../src/lib/document-title"
import type { Logger } from "../utils/logger"
import type { Env } from "./types"
import type { AgentResumeInput } from "./tools"
import { computeAgentDocumentDigest, validateAgentState } from "./document"
import {
  loadPromotedProviderContext,
  loadStagedSnapshot,
  saveStagedSnapshot,
  type ProviderContextPayload,
  type StagedSnapshotPayload,
} from "./artifact-store"
import { hydrateResumedExecution } from "./worker-hydration"
import { createUserProviderMessage } from "./worker-messages"
import { generateDocumentTitleWithGemini } from "./title-generator"
import type { AgentSseWriter } from "./stream"

interface InitializeWorkerInput {
  env: Env
  userId: string
  sessionId: string
  turnId: string
  baseDraftVersion: number
  userPrompt?: string
  attachments?: CanonicalAttachment[]
  providerContextRef?: string
  resumeInput?: AgentResumeInput
  initialSnapshot?: DocumentSnapshotV2
  writer: AgentSseWriter
  logger: Logger
  emitActivity: (kind: string, message: string) => Promise<void>
}

export type WorkerInitializationResult =
  | {
      ok: true
      snapshot: StagedSnapshotPayload
      providerMessages: ProviderContextPayload
      userRequest: string
    }
  | {
      ok: false
      code: string
      message: string
      diagnostic?: string
      internalMessage?: string
    }

async function promotedContext(input: InitializeWorkerInput): Promise<ProviderContextPayload> {
  if (!input.providerContextRef) return []
  const context = await loadPromotedProviderContext(
    input.env.DATA_BUCKET,
    input.providerContextRef,
    input.userId,
    input.sessionId,
  )
  return Array.isArray(context) ? [...context] : []
}

async function maybeGenerateTitle(
  input: InitializeWorkerInput,
  title: string,
  content: StagedSnapshotPayload["content"],
): Promise<string> {
  if (!isDefaultTitle(title) || !input.userPrompt) return title
  const turnCount = await input.env.DB.prepare(
    "SELECT COUNT(*) AS count FROM chat_turns_v3 WHERE user_id = ? AND session_id = ?",
  ).bind(input.userId, input.sessionId).first<{ count?: number }>()
    .then((row) => row?.count ?? 0)
    .catch(() => 0)
  if (turnCount > 1) return title

  try {
    const generated = await generateDocumentTitleWithGemini(input.env, input.userPrompt, content, input.logger)
    if (!generated) return title
    await input.env.DB.prepare(
      "UPDATE chat_sessions_v3 SET conversation_title = ?, updated_at = unixepoch() WHERE user_id = ? AND id = ? AND conversation_title IN ('New Chat', 'Untitled Chat')",
    ).bind(generated, input.userId, input.sessionId).run().catch(() => undefined)
    await input.writer.sendEvent("title_updated", { title: generated }).catch(() => undefined)
    await input.emitActivity("title", `Titled document "${generated}"`).catch(() => undefined)
    return generated
  } catch (error) {
    input.logger.warn("[agent worker] auto-titling failed", {
      error: error instanceof Error ? error.message : String(error),
    })
    return title
  }
}

async function initializeNewTurn(input: InitializeWorkerInput): Promise<WorkerInitializationResult> {
  if (!input.initialSnapshot) {
    const snapshot = await loadStagedSnapshot(input.env.DATA_BUCKET, input.userId, input.sessionId, input.turnId)
    if (!snapshot) return { ok: false, code: "INVALID_TURN_STATE", message: "No snapshot provided for turn." }
    const providerMessages = await promotedContext(input)
    if (input.userPrompt || input.attachments?.length) {
      providerMessages.push(createUserProviderMessage(input.turnId, input.userPrompt, input.attachments))
    }
    return {
      ok: true,
      snapshot,
      providerMessages,
      userRequest: input.userPrompt || snapshot.userRequest || "",
    }
  }

  const validated = validateAgentState({
    content: input.initialSnapshot.content,
    title: input.initialSnapshot.title,
    publishing: input.initialSnapshot.publishing,
    variables: input.initialSnapshot.variables,
  })
  if (!validated.success) {
    return {
      ok: false,
      code: "INVALID_DOCUMENT_STATE",
      message: "Initial document snapshot failed validation.",
      diagnostic: validated.message,
      internalMessage: `Initial document snapshot failed validation: ${validated.message}`,
    }
  }
  const title = await maybeGenerateTitle(input, validated.data.title ?? "Untitled document", validated.data.content)
  const digest = computeAgentDocumentDigest({ ...validated.data, title })
  const snapshot: StagedSnapshotPayload = {
    ...validated.data,
    title,
    cloudVersion: input.baseDraftVersion,
    digest,
    initialDigest: digest,
    initialContent: validated.data.content,
    initialTitle: title,
    initialPublishing: validated.data.publishing,
    initialVariables: validated.data.variables,
    userRequest: input.userPrompt || "",
  }
  await saveStagedSnapshot(input.env.DATA_BUCKET, input.userId, input.sessionId, input.turnId, snapshot)
  const providerMessages = await promotedContext(input)
  providerMessages.push(createUserProviderMessage(input.turnId, input.userPrompt, input.attachments))
  return { ok: true, snapshot, providerMessages, userRequest: input.userPrompt || "" }
}

export async function initializeAgentWorker(input: InitializeWorkerInput): Promise<WorkerInitializationResult> {
  if (!input.resumeInput) return initializeNewTurn(input)
  const hydrated = await hydrateResumedExecution({
    env: input.env,
    userId: input.userId,
    sessionId: input.sessionId,
    turnId: input.turnId,
    resumeInput: input.resumeInput,
    userPrompt: input.userPrompt,
  })
  return hydrated.ok
    ? {
        ok: true,
        snapshot: hydrated.snapshot,
        providerMessages: hydrated.providerMessages,
        userRequest: hydrated.userRequest,
      }
    : hydrated
}
