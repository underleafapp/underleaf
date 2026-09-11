import type { Env, StreamChunk, DocumentContent, PublishingSettings, VariableDefinition } from "./types"
import type { BudgetReservation } from "../utils/budget"
import type { Logger } from "../utils/logger"
import { sanitizeMessages, boundProviderMessages, buildDocumentManifest } from "./messages"
import { streamOpenAI, streamGemini, resolveAgentModelCandidates, normalizeAgentModelError, verifyDocumentState } from "./model"
import { TOOL_DEFINITIONS, executeTool, validateToolBatch, applyAgentResume, type AgentResumeInput, type ToolResult } from "./tools"
import { computeAgentDocumentDigest, validateAgentState } from "./document"
import { hydrateImageReferences } from "./media"
import { insertChatMessageV3 } from "./messages"
import { generateDocumentTitleWithGemini } from "./title-generator"
import { isDefaultTitle } from "../../../src/lib/document-title"
import {
  acquireAgentTurnLease,
  finishAgentTurn,
  isAgentTurnCancellationRequested,
  renewAgentTurnLease,
  setAgentTurnWaiting,
} from "./turns"
import { claimPendingSteers, hasPendingSteers, markSteersApplied, withdrawUnappliedSteers } from "./steering"
import { settleBudget } from "../utils/budget"
import { SYSTEM_PROMPT } from "./prompts"
import type { AgentSseWriter } from "./stream"
import type { CanonicalAttachment, DocumentSnapshotV2 } from "../../../src/types/agent-protocol"
import { hasExplicitNoChangeOutcome, isLikelyMutationRequest, summarizeDocumentDiff, type DocumentDiff } from "./integrity"

const MAX_STEPS = 16

export interface StagedSnapshotPayload {
  title: string
  content: DocumentContent
  publishing: PublishingSettings
  variables: VariableDefinition[]
  cloudVersion: number
  digest: string
  initialContent?: DocumentContent
  initialTitle?: string
  initialPublishing?: PublishingSettings
  initialVariables?: VariableDefinition[]
  userRequest?: string
  initialDigest?: string
  compiledDigest?: string
  compileAttempts?: number
}

function initialStateForSnapshot(snapshot: StagedSnapshotPayload): {
  content: DocumentContent
  title: string
  publishing: PublishingSettings
  variables: VariableDefinition[]
} {
  return {
    content: snapshot.initialContent ?? snapshot.content,
    title: snapshot.initialTitle ?? snapshot.title,
    publishing: snapshot.initialPublishing ?? snapshot.publishing,
    variables: snapshot.initialVariables ?? snapshot.variables,
  }
}

function currentStateForSnapshot(snapshot: StagedSnapshotPayload): {
  content: DocumentContent
  title: string
  publishing: PublishingSettings
  variables: VariableDefinition[]
} {
  return {
    content: snapshot.content,
    title: snapshot.title,
    publishing: snapshot.publishing,
    variables: snapshot.variables,
  }
}

function diffForSnapshot(snapshot: StagedSnapshotPayload): DocumentDiff {
  return summarizeDocumentDiff(initialStateForSnapshot(snapshot), currentStateForSnapshot(snapshot))
}

export async function saveStagedSnapshotToR2(
  bucket: R2Bucket | undefined,
  userId: string,
  sessionId: string,
  turnId: string,
  snapshot: StagedSnapshotPayload,
): Promise<string> {
  const key = `agent-checkpoints/${userId}/${sessionId}/${turnId}/staged.json`
  if (bucket) {
    await bucket.put(key, JSON.stringify(snapshot), {
      httpMetadata: { contentType: "application/json" },
    })
  }
  return key
}

export async function loadStagedSnapshotFromR2(
  bucket: R2Bucket | undefined,
  userId: string,
  sessionId: string,
  turnId: string,
): Promise<StagedSnapshotPayload | null> {
  if (!bucket) return null
  const key = `agent-checkpoints/${userId}/${sessionId}/${turnId}/staged.json`
  const obj = await bucket.get(key)
  if (!obj) return null
  try {
    const text = await obj.text()
    return JSON.parse(text)
  } catch {
    return null
  }
}

export async function saveProviderContextToR2(
  bucket: R2Bucket | undefined,
  userId: string,
  sessionId: string,
  turnId: string,
  context: unknown,
): Promise<string> {
  const key = `agent-checkpoints/${userId}/${sessionId}/${turnId}/provider-context.json`
  if (bucket) {
    await bucket.put(key, JSON.stringify(context), {
      httpMetadata: { contentType: "application/json" },
    })
  }
  return key
}

export async function loadProviderContextFromR2(
  bucket: R2Bucket | undefined,
  ref: string,
): Promise<any[] | null> {
  if (!bucket || !ref) return null
  const obj = await bucket.get(ref)
  if (!obj) return null
  try {
    const text = await obj.text()
    return JSON.parse(text)
  } catch {
    return null
  }
}

export async function applyPendingSteersToWorker(
  env: Env,
  userId: string,
  sessionId: string,
  turnId: string,
  providerMessages: any[],
  writer: AgentSseWriter,
): Promise<boolean> {
  const steers = await claimPendingSteers(env.DB, userId, sessionId, turnId)
  if (steers.length === 0) return false

  for (const steer of steers) {
    const steerParts: any[] = [{ type: "text", text: steer.input }]
    for (const attachment of steer.attachments) {
      steerParts.push({
        type: attachment.contentType.startsWith("image/") ? "image_ref" : "file_ref",
        url: attachment.url,
        contentType: attachment.contentType,
        filename: attachment.filename,
      })
    }

    providerMessages.push({
      id: steer.clientMessageId || crypto.randomUUID(),
      turnId,
      role: "user",
      content: steerParts.length === 1 && steerParts[0].type === "text" ? steerParts[0].text : steerParts,
      createdAt: Date.now(),
    })

    await insertChatMessageV3(env.DB, {
      userId,
      id: steer.clientMessageId || crypto.randomUUID(),
      sessionId,
      turnId,
      role: "user",
      displayKind: "text",
      content: steer.input,
    }).catch(() => undefined)

    await writer.sendEvent("steer_applied", {
      steerId: steer.id,
      clientMessageId: steer.clientMessageId,
      message: steer.input,
    })
  }

  await markSteersApplied(env.DB, userId, sessionId, turnId, steers.map((s) => s.id))
  return true
}

export interface RunAgentWorkerParams {
  env: Env
  userId: string
  userPlan: string
  sessionId: string
  turnId: string
  draftId: string
  modelPreference: string
  reasoningEffort?: string
  writer: AgentSseWriter
  logger: Logger
  budgetReservation?: BudgetReservation
  resumeInput?: AgentResumeInput
  initialSnapshot?: DocumentSnapshotV2
  baseDraftVersion: number
  baseDraftDigest: string
  userPrompt?: string
  attachments?: CanonicalAttachment[]
  providerContextRef?: string
}

export async function runAgentTurnWorker(params: RunAgentWorkerParams): Promise<void> {
  const {
    env,
    userId,
    userPlan,
    sessionId,
    turnId,
    draftId,
    modelPreference,
    reasoningEffort,
    writer,
    logger,
    budgetReservation,
    resumeInput,
    baseDraftVersion,
    baseDraftDigest,
    userPrompt,
    attachments,
  } = params

  let tokens = 0
  let leaseId = ""

  try {
    // 1. Acquire turn lease
    const leaseResult = await acquireAgentTurnLease(env.DB, userId, turnId)
  if (!leaseResult.ok || !leaseResult.leaseId) {
    logger.warn("[agent worker] failed to acquire turn lease", { reason: leaseResult.reason, turnId })
    if (leaseResult.reason === "cancelled") {
      await writer.sendEvent("turn_cancelled", { message: "Agent turn cancelled." })
    } else if (leaseResult.reason === "busy") {
      await writer.sendEvent("turn_failed", {
        code: "SESSION_BUSY",
        message: "Another worker is currently running this turn.",
        retryable: true,
      })
    }
    await writer.close()
    return
  }
    leaseId = leaseResult.leaseId

  // Send turn_started event
  await writer.sendEvent("turn_started", { acceptedAt: Date.now() })

  let stagedSnapshot: StagedSnapshotPayload
  let providerMessages: any[] = []
  let turnUserRequest = userPrompt || ""

  // 2. Hydrate or initialize staged snapshot & provider messages
  if (resumeInput) {
    // Resuming waiting turn: load staged snapshot and provider context
    const loadedSnapshot = await loadStagedSnapshotFromR2(env.DATA_BUCKET, userId, sessionId, turnId)
    if (!loadedSnapshot) {
      await finishAgentTurn(env.DB, {
        userId,
        sessionId,
        turnId,
        leaseId,
        status: "failed",
        errorCode: "STAGED_SNAPSHOT_NOT_FOUND",
        errorMessage: "Could not load staged snapshot to resume turn.",
      })
      await writer.sendEvent("turn_failed", {
        code: "STAGED_SNAPSHOT_NOT_FOUND",
        message: "Could not load staged snapshot to resume turn.",
        retryable: false,
      })
      await writer.close()
      return
    }

    const validatedLoaded = validateAgentState({
      content: loadedSnapshot.content,
      title: loadedSnapshot.title,
      publishing: loadedSnapshot.publishing,
      variables: loadedSnapshot.variables,
    })
    if (!validatedLoaded.success) {
      await finishAgentTurn(env.DB, {
        userId,
        sessionId,
        turnId,
        leaseId,
        status: "failed",
        errorCode: "INVALID_DOCUMENT_STATE",
        errorMessage: "Recovered staged snapshot failed validation: " + validatedLoaded.message,
      })
      await writer.sendEvent("turn_failed", {
        code: "INVALID_DOCUMENT_STATE",
        message: "Recovered staged snapshot failed validation.",
        retryable: false,
      })
      await writer.close()
      return
    }
    stagedSnapshot = loadedSnapshot
    turnUserRequest = userPrompt || loadedSnapshot.userRequest || ""

    // Waiting turns always resume from their own checkpoint. The session-level
    // provider reference belongs to the previously completed turn and is only
    // the starting context for a brand-new turn.
    const loadedProviderContext = await loadProviderContextFromR2(
      env.DATA_BUCKET,
      `agent-checkpoints/${userId}/${sessionId}/${turnId}/provider-context.json`,
    )

    if (loadedProviderContext && Array.isArray(loadedProviderContext)) {
      providerMessages = loadedProviderContext
      // Apply resume input to tool result in place
      const pseudoSession: any = { messages: providerMessages }
      if (!applyAgentResume(pseudoSession, resumeInput)) {
        throw new Error("The saved provider context has no matching tool call for this resume request.")
      }
      if (resumeInput.type === "compile_result") {
        stagedSnapshot.compiledDigest = resumeInput.ok ? stagedSnapshot.digest : undefined
      }
      providerMessages = pseudoSession.messages
    } else {
      await finishAgentTurn(env.DB, {
        userId,
        sessionId,
        turnId,
        leaseId,
        status: "failed",
        errorCode: "PROVIDER_CONTEXT_NOT_FOUND",
        errorMessage: "Could not load provider context to resume turn.",
      })
      await writer.sendEvent("turn_failed", {
        code: "PROVIDER_CONTEXT_NOT_FOUND",
        message: "Could not load provider context to resume turn.",
        retryable: false,
      })
      await writer.close()
      return
    }
  } else if (params.initialSnapshot) {
    const validatedInitial = validateAgentState({
      content: params.initialSnapshot.content,
      title: params.initialSnapshot.title,
      publishing: params.initialSnapshot.publishing,
      variables: params.initialSnapshot.variables,
    })
    if (!validatedInitial.success) {
      await finishAgentTurn(env.DB, {
        userId,
        sessionId,
        turnId,
        leaseId,
        status: "failed",
        errorCode: "INVALID_DOCUMENT_STATE",
        errorMessage: "Initial document snapshot failed validation: " + validatedInitial.message,
      })
      await writer.sendEvent("turn_failed", {
        code: "INVALID_DOCUMENT_STATE",
        message: "Initial document snapshot failed validation.",
        retryable: false,
      })
      await writer.close()
      return
    }

    // New turn: initialize staged snapshot
    const initialContent = validatedInitial.data.content as DocumentContent
    let initialTitle = validatedInitial.data.title ?? "Untitled document"

    // Auto-title document using Gemini after the first message if document is untitled
    if (isDefaultTitle(initialTitle) && userPrompt) {
      const turnsCount = await env.DB.prepare(
        "SELECT COUNT(*) AS count FROM chat_turns_v3 WHERE user_id = ? AND session_id = ?",
      ).bind(userId, sessionId).first<{ count?: number }>().then((r) => r?.count ?? 0).catch(() => 0)

      if (turnsCount <= 1) {
        try {
          const autoTitle = await generateDocumentTitleWithGemini(
            env,
            userPrompt,
            initialContent,
            logger,
          )
          if (autoTitle) {
            initialTitle = autoTitle
            // Also update conversation_title in chat_sessions_v3 if it was default
            await env.DB.prepare(
              "UPDATE chat_sessions_v3 SET conversation_title = ?, updated_at = unixepoch() WHERE user_id = ? AND id = ? AND conversation_title IN ('New Chat', 'Untitled Chat')",
            ).bind(autoTitle, userId, sessionId).run().catch(() => undefined)

            // Broadcast title_updated event and activity to client immediately
            await writer.sendEvent("title_updated", { title: autoTitle }).catch(() => undefined)
            await writer.sendEvent("activity", {
              kind: "title",
              message: `Titled document "${autoTitle}"`,
            }).catch(() => undefined)
          }
        } catch (err) {
          logger.warn("[agent worker] auto-titling failed", { error: err instanceof Error ? err.message : String(err) })
        }
      }
    }

    const initialPublishing = validatedInitial.data.publishing as PublishingSettings
    const initialVariables = validatedInitial.data.variables as VariableDefinition[]
    const digest = computeAgentDocumentDigest({
      content: initialContent,
      title: initialTitle,
      publishing: initialPublishing,
      variables: initialVariables,
    })

    stagedSnapshot = {
      title: initialTitle,
      content: initialContent,
      publishing: initialPublishing,
      variables: initialVariables,
      cloudVersion: baseDraftVersion,
      digest,
      initialDigest: digest,
      initialContent: initialContent,
      initialTitle,
      initialPublishing,
      initialVariables,
      userRequest: userPrompt || "",
    }

    await saveStagedSnapshotToR2(env.DATA_BUCKET, userId, sessionId, turnId, stagedSnapshot)

    // Check if session has previous promoted provider context
    if (params.providerContextRef) {
      const pastContext = await loadProviderContextFromR2(env.DATA_BUCKET, params.providerContextRef)
      if (pastContext && Array.isArray(pastContext)) {
        providerMessages = [...pastContext]
      }
    }

    // Append current user message
    const userMessageContentParts: any[] = []
    let promptText = userPrompt || ""
    if (attachments && attachments.length > 0) {
      const attachmentList = attachments
        .map((att, i) => `[Attachment ${i + 1}: "${att.filename || 'attachment'}", Type: ${att.contentType}, URL: "${att.url}"]`)
        .join("\n")
      promptText = promptText
        ? `${promptText}\n\nAttached files for this turn:\n${attachmentList}`
        : `Attached files for this turn:\n${attachmentList}`
    }
    if (promptText) {
      userMessageContentParts.push({ type: "text", text: promptText })
    }
    for (const attachment of attachments ?? []) {
      userMessageContentParts.push({
        type: attachment.contentType.startsWith("image/") ? "image_ref" : "file_ref",
        url: attachment.url,
        contentType: attachment.contentType,
        filename: attachment.filename,
      })
    }

    providerMessages.push({
      id: crypto.randomUUID(),
      turnId,
      role: "user",
      content: userMessageContentParts.length === 1 && userMessageContentParts[0].type === "text"
        ? userMessageContentParts[0].text
        : userMessageContentParts,
      createdAt: Date.now(),
    })
  } else {
    const loadedFromR2 = await loadStagedSnapshotFromR2(env.DATA_BUCKET, userId, sessionId, turnId)
    if (loadedFromR2) {
      stagedSnapshot = loadedFromR2
      turnUserRequest = userPrompt || loadedFromR2.userRequest || ""
      if (params.providerContextRef) {
        const pastContext = await loadProviderContextFromR2(env.DATA_BUCKET, params.providerContextRef)
        if (pastContext && Array.isArray(pastContext)) {
          providerMessages = [...pastContext]
        }
      }
      if (userPrompt || (attachments && attachments.length > 0)) {
        let resumePromptText = userPrompt || ""
        if (attachments && attachments.length > 0) {
          const attachmentList = attachments
            .map((att, i) => `[Attachment ${i + 1}: "${att.filename || 'attachment'}", Type: ${att.contentType}, URL: "${att.url}"]`)
            .join("\n")
          resumePromptText = resumePromptText
            ? `${resumePromptText}\n\nAttached files for this turn:\n${attachmentList}`
            : `Attached files for this turn:\n${attachmentList}`
        }
        const userMessageContentParts: any[] = [{ type: "text", text: resumePromptText }]
        for (const attachment of attachments ?? []) {
          userMessageContentParts.push({
            type: attachment.contentType.startsWith("image/") ? "image_ref" : "file_ref",
            url: attachment.url,
            contentType: attachment.contentType,
            filename: attachment.filename,
          })
        }
        providerMessages.push({
          id: crypto.randomUUID(),
          turnId,
          role: "user",
          content: userMessageContentParts.length === 1 && userMessageContentParts[0].type === "text"
            ? userMessageContentParts[0].text
            : userMessageContentParts,
          createdAt: Date.now(),
        })
      }
    } else {
      await finishAgentTurn(env.DB, {
        userId,
        sessionId,
        turnId,
        leaseId,
        status: "failed",
        errorCode: "INVALID_TURN_STATE",
        errorMessage: "No snapshot provided for turn.",
      })
      await writer.sendEvent("turn_failed", {
        code: "INVALID_TURN_STATE",
        message: "No snapshot provided for turn.",
        retryable: false,
      })
      await writer.close()
      return
    }
  }

  // Check for steering immediately upon starting or resuming
  await applyPendingSteersToWorker(env, userId, sessionId, turnId, providerMessages, writer)

  const modelCandidates = resolveAgentModelCandidates(modelPreference, userPlan, env)
  if (!modelCandidates.length) {
    await finishAgentTurn(env.DB, {
      userId,
      sessionId,
      turnId,
      leaseId,
      status: "failed",
      errorCode: "MODEL_UNAVAILABLE",
      errorMessage: "No AI provider models available.",
    })
    await writer.sendEvent("turn_failed", {
      code: "MODEL_UNAVAILABLE",
      message: "No AI provider models available.",
      retryable: true,
    })
    await writer.close()
    return
  }

  let step = 0
  let warnedForMissingComplete = false
  const imageCache = new Map<string, { data: string; contentType: string }>()

  while (step < MAX_STEPS) {
      // Check cancellation flag in DB
      if (await isAgentTurnCancellationRequested(env.DB, userId, turnId)) {
        await withdrawUnappliedSteers(env.DB, userId, sessionId, turnId, "Turn was cancelled by user")
        const cancelled = await finishAgentTurn(env.DB, { userId, sessionId, turnId, leaseId, status: "cancelled" })
        if (cancelled) await writer.sendEvent("turn_cancelled", { message: "Agent turn cancelled by user." })
        await writer.close()
        return
      }

      // Renew lease
      const renewed = await renewAgentTurnLease(env.DB, userId, turnId, leaseId)
      if (!renewed) {
        logger.warn("[agent worker] turn lease lost during renewal", { turnId })
        await writer.close()
        return
      }

      step++
      await writer.sendEvent("status", { status: "thinking" })

      // Boundary 1: Check for steering before provider call
      await applyPendingSteersToWorker(env, userId, sessionId, turnId, providerMessages, writer)

      const turnAttachments = attachments && attachments.length > 0
        ? `\n\nATTACHMENTS AVAILABLE IN THIS TURN:\n` +
          attachments.map((att, i) => `- "${att.filename || 'attachment'}" (${att.contentType}): url="${att.url}"`).join("\n") +
          `\nYou can inspect these attachments and insert them into the document as 'img' nodes using insertNodes:\n` +
          `{ "id": "<unique-id>", "type": "img", "url": "<attachment-url>", "caption": "<optional-caption>", "children": [{ "text": "" }] }`
        : ""

      const systemPrompt = `${SYSTEM_PROMPT}${turnAttachments}\n\nCURRENT DOCUMENT MANIFEST (use readDocument with stable IDs for complete nodes):\n${buildDocumentManifest(stagedSnapshot.content)}\n\nTITLE: ${stagedSnapshot.title}\nPUBLISHING: ${JSON.stringify(stagedSnapshot.publishing)}\nVARIABLES: ${JSON.stringify(stagedSnapshot.variables)}\n\nUse only native Plate operations in the tool catalog. Execute complete tool call to finish turn.`

      const contextMessages = boundProviderMessages(providerMessages)
      const hydratedMessages = await hydrateImageReferences(env.DB, env.DATA_BUCKET, userId, contextMessages, imageCache)
      const sanitized = sanitizeMessages(hydratedMessages)

      // Provider fallback with independent buffering & steering/cancel control watcher
      let response: { textContent: string; reasoningText?: string; toolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }>; usage: { totalTokens: number } } | null = null
      let lastError: unknown = null

      const abortController = new AbortController()
      let abortedReason: "steer" | "cancel" | null = null

      const watcherTimer = setInterval(async () => {
        if (abortController.signal.aborted) return
        try {
          if (await isAgentTurnCancellationRequested(env.DB, userId, turnId)) {
            abortedReason = "cancel"
            abortController.abort()
          } else if (await hasPendingSteers(env.DB, userId, sessionId, turnId)) {
            abortedReason = "steer"
            abortController.abort()
          }
        } catch {}
      }, 350)

      try {
        for (let cIdx = 0; cIdx < modelCandidates.length && !response; cIdx++) {
          const candidate = modelCandidates[cIdx]
          let candidateText = ""
          let candidateReasoning = ""
          let candidateToolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }> = []
          let candidateTokens = 0

          try {
            const onChunk = async (chunk: StreamChunk) => {
              if (chunk.type === "text" && chunk.content) candidateText += chunk.content
              else if (chunk.type === "reasoning" && chunk.content) candidateReasoning += chunk.content
              else if (chunk.type === "tool_call") {
                let parsedArgs: Record<string, unknown> = {}
                try {
                  parsedArgs = typeof chunk.args === "string" ? JSON.parse(chunk.args) : ((chunk.args as unknown as Record<string, unknown>) ?? {})
                } catch {}
                candidateToolCalls.push({
                  id: chunk.toolCallId || `call_${candidateToolCalls.length}`,
                  name: chunk.toolName || "",
                  args: parsedArgs,
                })
              }
            }

            const apiKey = candidate.apiKeys[0] || ""
            if (candidate.provider === "gemini") {
              const geminiRes = await streamGemini({
                provider: "gemini",
                modelName: candidate.modelName,
                systemPrompt,
                messages: sanitized,
                tools: TOOL_DEFINITIONS,
                apiKey,
                signal: abortController.signal,
                logger,
                onChunk,
                reasoningEffort,
              })
              candidateTokens = geminiRes.usage.totalTokens
              response = {
                textContent: geminiRes.textContent || candidateText,
                reasoningText: candidateReasoning,
                toolCalls: geminiRes.toolCalls.length ? geminiRes.toolCalls : candidateToolCalls,
                usage: { totalTokens: candidateTokens },
              }
            } else {
              const openaiRes = await streamOpenAI({
                provider: candidate.provider as any,
                modelName: candidate.modelName,
                systemPrompt,
                messages: sanitized,
                tools: TOOL_DEFINITIONS,
                apiKey,
                signal: abortController.signal,
                logger,
                onChunk,
                reasoningEffort,
              })
              candidateTokens = openaiRes.usage.totalTokens
              response = {
                textContent: openaiRes.textContent || candidateText,
                reasoningText: candidateReasoning,
                toolCalls: openaiRes.toolCalls.length ? openaiRes.toolCalls : candidateToolCalls,
                usage: { totalTokens: candidateTokens },
              }
            }
          } catch (err) {
            if (abortedReason === "steer" || abortedReason === "cancel") {
              break
            }
            lastError = err
            logger.warn("[agent worker] candidate failed, discarding buffer and trying fallback", {
              provider: candidate.provider,
              model: candidate.modelName,
              error: String(err),
            })
            // Buffer is discarded by looping to next candidate with fresh candidateText
          }
        }
      } finally {
        clearInterval(watcherTimer)
      }

      if (abortedReason === "cancel" || (await isAgentTurnCancellationRequested(env.DB, userId, turnId))) {
        await withdrawUnappliedSteers(env.DB, userId, sessionId, turnId, "Turn was cancelled by user")
        const cancelled = await finishAgentTurn(env.DB, { userId, sessionId, turnId, leaseId, status: "cancelled" })
        if (cancelled) await writer.sendEvent("turn_cancelled", { message: "Agent turn cancelled by user." })
        await writer.close()
        return
      }

      if (abortedReason === "steer") {
        await applyPendingSteersToWorker(env, userId, sessionId, turnId, providerMessages, writer)
        await writer.sendEvent("activity", { kind: "steer", message: "Steering active run..." })
        continue
      }

      if (!response) {
        throw lastError || new Error("No provider response available")
      }

      tokens += response.usage.totalTokens

      // Check cancellation again
      if (await isAgentTurnCancellationRequested(env.DB, userId, turnId)) {
        await withdrawUnappliedSteers(env.DB, userId, sessionId, turnId, "Turn was cancelled by user")
        const cancelled = await finishAgentTurn(env.DB, { userId, sessionId, turnId, leaseId, status: "cancelled" })
        if (cancelled) await writer.sendEvent("turn_cancelled", { message: "Agent turn cancelled by user." })
        await writer.close()
        return
      }

      // Record assistant call in provider context
      const assistantParts: any[] = []
      if (response.reasoningText) assistantParts.push({ type: "reasoning", text: response.reasoningText })
      if (response.textContent) assistantParts.push({ type: "text", text: response.textContent })
      for (const call of response.toolCalls) {
        assistantParts.push({ type: "tool-call", toolCallId: call.id, toolName: call.name, input: call.args })
      }
      providerMessages.push({
        id: crypto.randomUUID(),
        turnId,
        role: "assistant",
        content: assistantParts,
        createdAt: Date.now(),
      })

      // Boundary 2: Check for steering after provider output, before executing proposed tools
      const steeredBeforeTools = await applyPendingSteersToWorker(
        env,
        userId,
        sessionId,
        turnId,
        providerMessages,
        writer,
      )
      if (steeredBeforeTools) {
        if (response.toolCalls.length > 0) {
          providerMessages.push({
            id: crypto.randomUUID(),
            turnId,
            role: "tool",
            content: response.toolCalls.map((c) => ({
              type: "tool-result",
              toolCallId: c.id,
              toolName: c.name,
              output: {
                type: "json",
                value: { ok: false, error: "Steering instruction received before tool execution; tool cancelled." },
              },
            })),
            createdAt: Date.now(),
          })
        }
        await writer.sendEvent("activity", {
          kind: "steer",
          message: "Applying steering instruction...",
        })
        continue
      }

      // If tool calls are present: validate and execute
      if (response.toolCalls.length > 0) {
        await writer.sendEvent("status", { status: "executing" })

        const validation = validateToolBatch(response.toolCalls)
        if (!validation.valid || !validation.calls) {
          // Send validation error to model for self-correction without applying side effects
          providerMessages.push({
            id: crypto.randomUUID(),
            turnId,
            role: "tool",
            content: response.toolCalls.map((c) => ({
              type: "tool-result",
              toolCallId: c.id,
              toolName: c.name,
              output: { type: "json", value: { ok: false, error: validation.error } },
            })),
            createdAt: Date.now(),
          })
          await writer.sendEvent("activity", {
            kind: "warning",
            message: "Self-correcting tool call sequence...",
          })
          continue
        }

        // Execute valid calls sequentially on staged snapshot
        const toolResults: any[] = []
        let controlCallRequested: { type: "askUser" | "compileDocument" | "complete"; call: any } | null = null

        // Execute mutations on snapshot
        const pseudoSession: any = {
          content: structuredClone(stagedSnapshot.content),
          title: stagedSnapshot.title,
          publishing: structuredClone(stagedSnapshot.publishing),
          variables: structuredClone(stagedSnapshot.variables),
          status: "active",
        }

        let batchFailed = false
        for (const call of validation.calls) {
          const currentDigest = computeAgentDocumentDigest({ content: pseudoSession.content, title: pseudoSession.title, publishing: pseudoSession.publishing, variables: pseudoSession.variables })
          const needsCompile = call.name === "complete"
            && currentDigest !== (stagedSnapshot.initialDigest ?? baseDraftDigest)
            && currentDigest !== stagedSnapshot.compiledDigest
          const completeChanges = call.name === "complete" && Array.isArray(call.args.changesMade)
            ? call.args.changesMade.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
            : []
          const isNoOpCompletion = call.name === "complete"
            && currentDigest === (stagedSnapshot.initialDigest ?? baseDraftDigest)
          const noOpCompletionError = isNoOpCompletion && completeChanges.length > 0
            ? "complete claimed changes, but the staged document digest is unchanged. Retry the requested edit and only call complete after a successful mutation."
            : isNoOpCompletion
              && isLikelyMutationRequest(turnUserRequest)
              && !hasExplicitNoChangeOutcome(call.args)
              ? "complete would finish a mutation request with no document changes. Retry the edit, or explicitly state in validation/message that no change was necessary."
              : undefined
          const res: ToolResult = batchFailed
            ? { toolName: call.name, success: false, error: "An earlier operation in this batch failed. Read the document and retry the remaining operations." }
            : noOpCompletionError
              ? { toolName: call.name, success: false, error: noOpCompletionError }
            : needsCompile
              ? { toolName: call.name, success: false, error: "Compile the edited document with compileDocument and fix any errors before calling complete." }
              : executeTool(call.name, call.args, pseudoSession, JSON.stringify(stagedSnapshot.initialContent ?? stagedSnapshot.content))
          if (!res.success) batchFailed = true
          toolResults.push({
            type: "tool-result",
            toolCallId: call.toolCallId,
            toolName: call.name,
            output: {
              type: "json",
              value: res.success ? { ok: true, operation: res.operation, state: res.state } : { ok: false, error: res.error },
            },
          })

          if (res.success) {
            if (call.name === "askUser") {
              controlCallRequested = { type: "askUser", call }
            } else if (call.name === "compileDocument") {
              controlCallRequested = { type: "compileDocument", call }
            } else if (call.name === "complete") {
              controlCallRequested = { type: "complete", call }
            } else {
              await writer.sendEvent("activity", {
                kind: "edit",
                message: `Prepared ${call.name} in the staged document`,
              })
            }
          }
        }

        // Append tool results to provider context
        providerMessages.push({
          id: crypto.randomUUID(),
          turnId,
          role: "tool",
          content: toolResults,
          createdAt: Date.now(),
        })

        // Update staged snapshot
        const validatedNextState = validateAgentState({
          content: pseudoSession.content,
          title: pseudoSession.title,
          publishing: pseudoSession.publishing,
          variables: pseudoSession.variables,
        })

        if (validatedNextState.success) {
          stagedSnapshot = {
            ...stagedSnapshot,
            title: validatedNextState.data.title,
            content: validatedNextState.data.content,
            publishing: validatedNextState.data.publishing,
            variables: validatedNextState.data.variables,
            cloudVersion: baseDraftVersion,
            digest: computeAgentDocumentDigest({
              content: validatedNextState.data.content,
              title: validatedNextState.data.title,
              publishing: validatedNextState.data.publishing,
              variables: validatedNextState.data.variables,
            }),
          }
          await saveStagedSnapshotToR2(env.DATA_BUCKET, userId, sessionId, turnId, stagedSnapshot)

          // Deterministic digest checks above prevent false-success no-ops.
          // The existing critic is a secondary request-vs-document check for
          // semantic misses (wrong section, omitted code, etc.); it fails open
          // on provider errors and can never replace the digest guard.
          if (controlCallRequested?.type === "complete" && turnUserRequest.trim()) {
            const candidate = modelCandidates[0]
            if (candidate?.apiKeys[0]) {
              const diff = diffForSnapshot(stagedSnapshot)
              await writer.sendEvent("activity", {
                kind: "status",
                message: "Verifying the staged document...",
              }).catch(() => undefined)

              let verification: { ok: boolean; issues: string[] } | null = null
              try {
                verification = await verifyDocumentState(
                  candidate.provider,
                  env,
                  turnUserRequest,
                  diff.summary,
                  buildDocumentManifest(stagedSnapshot.content),
                  candidate.apiKeys[0],
                  undefined,
                  (usedTokens) => { tokens += usedTokens },
                )
              } catch (error) {
                logger.warn("[agent worker] final document critic failed open", {
                  turnId,
                  error: error instanceof Error ? error.message : String(error),
                })
              }

              if (verification && !verification.ok) {
                const issues = verification.issues.join("; ") || "The final document did not satisfy the request."
                const result = toolResults.find((item) => item.toolCallId === controlCallRequested?.call.toolCallId)
                if (result) {
                  result.output = {
                    type: "json",
                    value: { ok: false, error: `Final document verification failed: ${issues}` },
                  }
                }
                controlCallRequested = null
                await writer.sendEvent("activity", {
                  kind: "warning",
                  message: "The final document needs another edit; asking the agent to repair it.",
                }).catch(() => undefined)
              }
            }
          }
        } else {
          // Revert pseudoSession to previous valid stagedSnapshot
          pseudoSession.content = JSON.parse(JSON.stringify(stagedSnapshot.content))
          pseudoSession.title = stagedSnapshot.title
          pseudoSession.publishing = JSON.parse(JSON.stringify(stagedSnapshot.publishing))
          pseudoSession.variables = JSON.parse(JSON.stringify(stagedSnapshot.variables))

          // Record a tool error for the model
          toolResults.push({
            type: "tool-result",
            toolCallId: "validation-error",
            toolName: "documentValidation",
            output: {
              type: "error",
              value: `Document validation failed: ${validatedNextState.message}. Edits from this step were reverted. Please fix the structure and try again.`,
            },
          })

          // Do NOT execute control calls on invalid document state
          controlCallRequested = null
        }

        // Boundary 3: Check for steering after applied tool batch
        const steeredAfterTools = await applyPendingSteersToWorker(env, userId, sessionId, turnId, providerMessages, writer)
        if (steeredAfterTools && controlCallRequested) {
          const result = toolResults.find((item) => item.toolCallId === controlCallRequested?.call.toolCallId)
          if (result) result.output = { type: "json", value: { ok: false, error: "A new steering instruction arrived. Handle it before asking, compiling, or completing." } }
          controlCallRequested = null
        }
        if (await isAgentTurnCancellationRequested(env.DB, userId, turnId)) continue

        // Handle control calls
        if (controlCallRequested) {
          if (controlCallRequested.type === "askUser") {
            const questionArgs = controlCallRequested.call.args
            const questionId = String(questionArgs.questionId || crypto.randomUUID())
            const resumeToken = crypto.randomUUID()
            const questionText = String(questionArgs.question)
            const options = Array.isArray(questionArgs.options) ? questionArgs.options : undefined

            const checkpointKey = await saveStagedSnapshotToR2(env.DATA_BUCKET, userId, sessionId, turnId, stagedSnapshot)
            await saveProviderContextToR2(env.DATA_BUCKET, userId, sessionId, turnId, providerMessages)

            const waitingSet = await setAgentTurnWaiting(env.DB, {
              userId,
              sessionId,
              turnId,
              leaseId,
              status: "waiting_user",
              resumeToken,
              resumeKind: "answer",
              resumePayload: {
                questionId,
                question: questionText,
                options,
              },
              lastEventId: writer.lastEventId + 2,
              r2CheckpointKey: checkpointKey,
              checkpointVersion: baseDraftVersion,
              checkpointDigest: stagedSnapshot.digest,
            })
            if (!waitingSet) {
              if (await isAgentTurnCancellationRequested(env.DB, userId, turnId)) continue
              logger.warn("[agent worker] lost lease before waiting_user transition", { turnId })
              await writer.close()
              return
            }

            // The resume payload is authoritative; transcript persistence is
            // best-effort and must not turn a successfully waiting turn into a
            // false streamed failure.
            await insertChatMessageV3(env.DB, {
              userId,
              id: crypto.randomUUID(),
              sessionId,
              turnId,
              role: "assistant",
              displayKind: "question",
              content: {
                questionId,
                question: questionText,
                options,
              },
            }).catch((error) => {
              logger.warn("[agent worker] failed to persist question transcript", { turnId, error: String(error) })
            })

            await writer.sendEvent("question", {
              questionId,
              question: questionText,
              options,
              resumeToken,
            })
            await writer.sendEvent("turn_finished", {
              outcome: "waiting_user",
              snapshot: { version: baseDraftVersion, digest: stagedSnapshot.digest },
            })
            await writer.close()
            return
          }

          if (controlCallRequested.type === "compileDocument") {
            const attempt = (stagedSnapshot.compileAttempts ?? 0) + 1
            if (attempt > 5) throw new Error("The document could not be verified after five compilation attempts. Please inspect the compilation errors and retry.")
            stagedSnapshot.compileAttempts = attempt
            const resumeToken = crypto.randomUUID()
            const checkpointKey = await saveStagedSnapshotToR2(env.DATA_BUCKET, userId, sessionId, turnId, stagedSnapshot)
            await saveProviderContextToR2(env.DATA_BUCKET, userId, sessionId, turnId, providerMessages)

            const waitingSet = await setAgentTurnWaiting(env.DB, {
              userId,
              sessionId,
              turnId,
              leaseId,
              status: "waiting_compile",
              resumeToken,
              resumeKind: "compile_result",
              resumePayload: {
                attempt,
              },
              lastEventId: writer.lastEventId + 2,
              r2CheckpointKey: checkpointKey,
              checkpointVersion: baseDraftVersion,
              checkpointDigest: stagedSnapshot.digest,
            })
            if (!waitingSet) {
              if (await isAgentTurnCancellationRequested(env.DB, userId, turnId)) continue
              logger.warn("[agent worker] lost lease before waiting_compile transition", { turnId })
              await writer.close()
              return
            }

            await writer.sendEvent("compile_requested", {
              resumeToken,
              attempt,
              snapshot: { version: baseDraftVersion, digest: stagedSnapshot.digest },
            })
            await writer.sendEvent("turn_finished", {
              outcome: "waiting_compile",
              snapshot: { version: baseDraftVersion, digest: stagedSnapshot.digest },
            })
            await writer.close()
            return
          }

          if (controlCallRequested.type === "complete") {
            const completeArgs = controlCallRequested.call.args
            const modelMessage = String(completeArgs.message || "Edits completed successfully.")
            const actualDiff = diffForSnapshot(stagedSnapshot)
            const message = actualDiff.changed
              ? `${modelMessage}\n\nVerified changes: ${actualDiff.summary}`
              : /^no document changes were applied\b/i.test(modelMessage.trim())
                ? modelMessage
                : `No document changes were applied. ${modelMessage}`
            const checkpointKey = await saveStagedSnapshotToR2(env.DATA_BUCKET, userId, sessionId, turnId, stagedSnapshot)
            const providerContextKey = await saveProviderContextToR2(env.DATA_BUCKET, userId, sessionId, turnId, providerMessages)

            // Atomically mark turn completed, insert final assistant message, and promote provider context
            const finishSuccess = await finishAgentTurn(env.DB, {
              userId,
              sessionId,
              turnId,
              leaseId,
              status: "completed",
              lastEventId: writer.lastEventId + 1,
              r2CheckpointKey: checkpointKey,
              checkpointVersion: baseDraftVersion,
              checkpointDigest: stagedSnapshot.digest,
              finalAssistantMessage: {
                id: crypto.randomUUID(),
                displayKind: "text",
                content: message,
              },
              providerContextRef: providerContextKey,
            })

            if (!finishSuccess) {
              if (await isAgentTurnCancellationRequested(env.DB, userId, turnId)) continue
              if (await hasPendingSteers(env.DB, userId, sessionId, turnId)) {
                logger.info("[agent worker] steer arrived before complete commit; continuing turn", { turnId })
                await applyPendingSteersToWorker(env, userId, sessionId, turnId, providerMessages, writer)
                continue
              }
              logger.warn("[agent worker] failed to commit terminal complete status (lease lost or turn finished)", { turnId })
              await writer.close()
              return
            }

            await writer.sendEvent("turn_finished", {
              outcome: "completed",
              message,
              snapshot: { version: baseDraftVersion, digest: stagedSnapshot.digest },
            })
            await writer.close()
            return
          }
        }
      } else {
        // Provider returned text without tool calls
        if (!warnedForMissingComplete) {
          warnedForMissingComplete = true
          providerMessages.push({
            id: crypto.randomUUID(),
            turnId,
            role: "user",
            content: "You must call the complete tool to finish this turn and record your changes.",
            createdAt: Date.now(),
          })
          await writer.sendEvent("activity", {
            kind: "warning",
            message: "Awaiting complete tool call...",
          })
          continue
        } else {
          // Second time stopping without complete tool call -> fail with INCOMPLETE_AGENT_RUN
          await finishAgentTurn(env.DB, {
            userId,
            sessionId,
            turnId,
            leaseId,
            status: "failed",
            errorCode: "INCOMPLETE_AGENT_RUN",
            errorMessage: "The agent stopped without completing its task.",
          })
          await writer.sendEvent("turn_failed", {
            code: "INCOMPLETE_AGENT_RUN",
            message: "The agent stopped without completing its task.",
            retryable: true,
          })
          await writer.close()
          return
        }
      }
    }

    // If max steps reached without complete: provide continuation
    const resumeToken = crypto.randomUUID()
    const checkpointKey = await saveStagedSnapshotToR2(env.DATA_BUCKET, userId, sessionId, turnId, stagedSnapshot)
    await saveProviderContextToR2(env.DATA_BUCKET, userId, sessionId, turnId, providerMessages)

    const waitingSet = await setAgentTurnWaiting(env.DB, {
      userId,
      sessionId,
      turnId,
      leaseId,
      status: "waiting_continue",
      lastEventId: writer.lastEventId + 2,
      resumeToken,
      resumeKind: "continue",
      r2CheckpointKey: checkpointKey,
      checkpointVersion: baseDraftVersion,
      checkpointDigest: stagedSnapshot.digest,
    })
    if (!waitingSet) {
      if (await isAgentTurnCancellationRequested(env.DB, userId, turnId)) {
        const cancelled = await finishAgentTurn(env.DB, { userId, sessionId, turnId, leaseId, status: "cancelled", lastEventId: writer.lastEventId + 1 })
        if (cancelled) await writer.sendEvent("turn_cancelled", { message: "Agent turn cancelled by user." })
      }
      logger.warn("[agent worker] lost lease before waiting_continue transition", { turnId })
      await writer.close()
      return
    }

    await writer.sendEvent("continuation_available", {
      resumeToken,
      reason: "step_limit",
      expiresAt: Date.now() + 600_000,
    })
    await writer.sendEvent("turn_finished", {
      outcome: "waiting_continue",
      snapshot: { version: baseDraftVersion, digest: stagedSnapshot.digest },
    })
    await writer.close()
  } catch (error) {
    logger.error("[agent worker] uncaught error in turn loop", { error: String(error), turnId })
    const normalized = normalizeAgentModelError(error)
    const finishSuccess = await finishAgentTurn(env.DB, {
      userId,
      sessionId,
      turnId,
      ...(leaseId ? { leaseId } : {}),
      status: "failed",
      errorCode: normalized.code,
      errorMessage: normalized.message,
    })
    if (finishSuccess) {
      await writer.sendEvent("turn_failed", {
        code: normalized.code,
        message: normalized.message,
        retryable: normalized.retryable,
      })
    }
    await writer.close()
  } finally {
    if (budgetReservation) {
      await settleBudget(env, userPlan, userId, 50_000, tokens, {
        skipTotal: !budgetReservation.totalReserved,
      }).catch(() => undefined)
    }
  }
}
