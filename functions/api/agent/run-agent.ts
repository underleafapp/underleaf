import type { Env, StreamChunk, DocumentContent, PublishingSettings, VariableDefinition } from "./types"
import type { AgentMessagePart } from "./model-types"
import type { BudgetReservation } from "../utils/budget"
import type { Logger } from "../utils/logger"
import { sanitizeMessages, boundProviderMessages, repairToolCallOrdering, buildDocumentManifest } from "./messages"
import { streamOpenAI, streamGemini, resolveAgentModelCandidates, normalizeAgentModelError, shouldRetryModelCandidate, verifyDocumentState } from "./model"
import { TOOL_DEFINITIONS, executeTool, validateToolBatch, type AgentResumeInput, type ParsedToolCall, type ToolResult, type ToolExecutionSession } from "./tools"
import { computeAgentDocumentDigest, validateAgentState } from "./document"
import { hydrateImageReferences } from "./media"
import { generateDocumentTitleWithGemini } from "./title-generator"
import { isDefaultTitle } from "../../../src/lib/document-title"
import {
  acquireAgentTurnLease,
  finishAgentTurn,
  isAgentTurnCancellationRequested,
  renewAgentTurnLease,
} from "./turns"
import { hasPendingSteers, withdrawUnappliedSteers } from "./steering"
import { settleBudget } from "../utils/budget"
import { SYSTEM_PROMPT } from "./prompts"
import type { AgentSseWriter } from "./stream"
import type { CanonicalAttachment, DocumentSnapshotV2 } from "../../../src/types/agent-protocol"
import { hasExplicitNoChangeOutcome, isLikelyMutationRequest } from "./integrity"
import {
  loadPromotedProviderContext,
  loadStagedSnapshot,
  saveStagedSnapshot,
  type ProviderContextPayload,
  type StagedSnapshotPayload,
} from "./artifact-store"
import { completeAgentTurn } from "./worker-completion"
import { applyPendingSteersToWorker } from "./worker-steering"
import { waitForCompile, waitForContinuation, waitForUser } from "./worker-wait"
import { hydrateResumedExecution } from "./worker-hydration"
import { diffForSnapshot } from "./snapshot-state"
import { agentToolActivityMessage, createActivityEmitter } from "./worker-activity"

const MAX_STEPS = 16

export type { ProviderContextPayload, StagedSnapshotPayload }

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
  let providerMessages: ProviderContextPayload = []
  let turnUserRequest = userPrompt || ""

  // Activity is both a live SSE marker and a durable transcript entry. The
  // client can therefore show every tool step after a reconnect instead of
  // only whichever step happened most recently.
  const emitActivity = createActivityEmitter({ db: env.DB, userId, sessionId, turnId, writer, logger })

  // 2. Hydrate or initialize staged snapshot & provider messages
  if (resumeInput) {
    const hydrated = await hydrateResumedExecution({
      env,
      userId,
      sessionId,
      turnId,
      resumeInput,
      userPrompt,
    })
    if (!hydrated.ok) {
      if (hydrated.diagnostic) {
        logger.warn("[agent worker] resumed execution hydration failed validation", {
          turnId,
          code: hydrated.code,
          diagnostic: hydrated.diagnostic,
        })
      }
      await finishAgentTurn(env.DB, {
        userId,
        sessionId,
        turnId,
        leaseId,
        status: "failed",
        lastEventId: writer.lastEventId + 1,
        errorCode: hydrated.code,
        errorMessage: hydrated.message,
      })
      await writer.sendEvent("turn_failed", {
        code: hydrated.code,
        message: hydrated.message,
        retryable: false,
      })
      await writer.close()
      return
    }
    stagedSnapshot = hydrated.snapshot
    providerMessages = hydrated.providerMessages
    turnUserRequest = hydrated.userRequest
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
        lastEventId: writer.lastEventId + 1,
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
            await emitActivity("title", `Titled document "${autoTitle}"`).catch(() => undefined)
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

    await saveStagedSnapshot(env.DATA_BUCKET, userId, sessionId, turnId, stagedSnapshot)

    // Check if session has previous promoted provider context
    if (params.providerContextRef) {
      const pastContext = await loadPromotedProviderContext(env.DATA_BUCKET, params.providerContextRef, userId, sessionId)
      if (pastContext && Array.isArray(pastContext)) {
        providerMessages = [...pastContext]
      }
    }

    // Append current user message
    const userMessageContentParts: AgentMessagePart[] = []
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

    const userContent = userMessageContentParts.length === 1 && userMessageContentParts[0]?.type === "text"
      ? userMessageContentParts[0].text ?? ""
      : userMessageContentParts
    providerMessages.push({
      id: crypto.randomUUID(),
      turnId,
      role: "user",
      content: userContent,
      createdAt: Date.now(),
    })
  } else {
    const loadedFromR2 = await loadStagedSnapshot(env.DATA_BUCKET, userId, sessionId, turnId)
    if (loadedFromR2) {
      stagedSnapshot = loadedFromR2
      turnUserRequest = userPrompt || loadedFromR2.userRequest || ""
      if (params.providerContextRef) {
        const pastContext = await loadPromotedProviderContext(env.DATA_BUCKET, params.providerContextRef, userId, sessionId)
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
        const userMessageContentParts: AgentMessagePart[] = [{ type: "text", text: resumePromptText }]
        for (const attachment of attachments ?? []) {
          userMessageContentParts.push({
            type: attachment.contentType.startsWith("image/") ? "image_ref" : "file_ref",
            url: attachment.url,
            contentType: attachment.contentType,
            filename: attachment.filename,
          })
        }
        const resumeContent = userMessageContentParts.length === 1 && userMessageContentParts[0]?.type === "text"
          ? userMessageContentParts[0].text ?? ""
          : userMessageContentParts
        providerMessages.push({
          id: crypto.randomUUID(),
          turnId,
          role: "user",
          content: resumeContent,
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
        lastEventId: writer.lastEventId + 1,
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
      lastEventId: writer.lastEventId + 1,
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
        const cancelled = await finishAgentTurn(env.DB, { userId, sessionId, turnId, leaseId, status: "cancelled", lastEventId: writer.lastEventId + 1 })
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

      // A reconnect/steer can leave an older provider context with an orphan
      // tool result or an incomplete call group. Repair it at the provider
      // boundary so one corrupt history cannot make every model candidate
      // fail with a provider 400.
      const contextMessages = repairToolCallOrdering(boundProviderMessages(providerMessages))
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
          // Rotate through every configured key before moving to the next
          // provider/model. A single exhausted key must not make a healthy
          // secondary key unreachable.
          for (let keyIdx = 0; keyIdx < candidate.apiKeys.length && !response; keyIdx++) {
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
                  const parsed: unknown = chunk.args ? JSON.parse(chunk.args) : {}
                  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                    parsedArgs = parsed as Record<string, unknown>
                  }
                } catch {
                  // The provider adapter validates its final tool call; this
                  // fallback only keeps streamed activity from crashing.
                }
                candidateToolCalls.push({
                  id: chunk.toolCallId || `call_${candidateToolCalls.length}`,
                  name: chunk.toolName || "",
                  args: parsedArgs,
                })
              }
            }

            const apiKey = candidate.apiKeys[keyIdx] || ""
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
                provider: candidate.provider,
                modelName: candidate.modelName,
                systemPrompt,
                messages: sanitized,
                tools: TOOL_DEFINITIONS,
                apiKey,
                signal: abortController.signal,
                logger,
                onChunk,
                reasoningEffort,
                // Document mutations must stay inside the native tool path.
                // Without this, the model can answer in prose twice and the
                // worker reports INCOMPLETE_AGENT_RUN without applying edits.
                forceToolChoice: isLikelyMutationRequest(turnUserRequest),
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
              // Permanent protocol/input failures must reach the normal
              // terminal error path. Only transient provider failures may
              // consume another key or model candidate.
              if (!shouldRetryModelCandidate(err)) throw err
              logger.warn("[agent worker] candidate failed, discarding buffer and trying fallback", {
                provider: candidate.provider,
                model: candidate.modelName,
                keyIndex: keyIdx,
                error: String(err),
              })
              // Buffer is discarded by looping to the next key with fresh
              // candidate text, preserving a clean provider response.
            }
          }
        }
      } finally {
        clearInterval(watcherTimer)
      }

      if (abortedReason === "cancel" || (await isAgentTurnCancellationRequested(env.DB, userId, turnId))) {
        await withdrawUnappliedSteers(env.DB, userId, sessionId, turnId, "Turn was cancelled by user")
        const cancelled = await finishAgentTurn(env.DB, { userId, sessionId, turnId, leaseId, status: "cancelled", lastEventId: writer.lastEventId + 1 })
        if (cancelled) await writer.sendEvent("turn_cancelled", { message: "Agent turn cancelled by user." })
        await writer.close()
        return
      }

      if (abortedReason === "steer") {
        await applyPendingSteersToWorker(env, userId, sessionId, turnId, providerMessages, writer)
        await emitActivity("steer", "Steering active run...")
        continue
      }

      if (!response) {
        throw lastError || new Error("No provider response available")
      }

      tokens += response.usage.totalTokens

      // Check cancellation again
      if (await isAgentTurnCancellationRequested(env.DB, userId, turnId)) {
        await withdrawUnappliedSteers(env.DB, userId, sessionId, turnId, "Turn was cancelled by user")
        const cancelled = await finishAgentTurn(env.DB, { userId, sessionId, turnId, leaseId, status: "cancelled", lastEventId: writer.lastEventId + 1 })
        if (cancelled) await writer.sendEvent("turn_cancelled", { message: "Agent turn cancelled by user." })
        await writer.close()
        return
      }

      // Record assistant call in provider context
      const assistantParts: AgentMessagePart[] = []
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
        await emitActivity("steer", "Applying steering instruction...")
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
          await emitActivity("warning", "Self-correcting tool call sequence...")
          continue
        }

        // Execute valid calls sequentially on staged snapshot
        const toolResults: AgentMessagePart[] = []
        let controlCallRequested: { type: "askUser" | "compileDocument" | "complete"; call: ParsedToolCall } | null = null

        // Execute mutations on snapshot
        const pseudoSession: ToolExecutionSession = {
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
              await emitActivity("edit", agentToolActivityMessage(call.name))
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
          await saveStagedSnapshot(env.DATA_BUCKET, userId, sessionId, turnId, stagedSnapshot)

          // Deterministic digest checks above prevent false-success no-ops.
          // The existing critic is a secondary request-vs-document check for
          // semantic misses (wrong section, omitted code, etc.); it fails open
          // on provider errors and can never replace the digest guard.
          if (controlCallRequested?.type === "complete" && turnUserRequest.trim()) {
            const candidate = modelCandidates[0]
            if (candidate?.apiKeys[0]) {
              const diff = diffForSnapshot(stagedSnapshot)
              await emitActivity("status", "Verifying the staged document...").catch(() => undefined)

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
                await emitActivity("warning", "The final document needs another edit; asking the agent to repair it.").catch(() => undefined)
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
            const waiting = await waitForUser({
              env,
              userId,
              sessionId,
              turnId,
              leaseId,
              baseDraftVersion,
              stagedSnapshot,
              providerMessages,
              writer,
            }, questionArgs)
            if (!waiting.transitioned) {
              if (await isAgentTurnCancellationRequested(env.DB, userId, turnId)) continue
              logger.warn("[agent worker] lost lease before waiting_user transition", { turnId })
              await writer.close()
              return
            }
            return
          }

          if (controlCallRequested.type === "compileDocument") {
            const attempt = (stagedSnapshot.compileAttempts ?? 0) + 1
            if (attempt > 5) throw new Error("The document could not be verified after five compilation attempts. Please inspect the compilation errors and retry.")
            stagedSnapshot.compileAttempts = attempt
            const waiting = await waitForCompile({
              env,
              userId,
              sessionId,
              turnId,
              leaseId,
              baseDraftVersion,
              stagedSnapshot,
              providerMessages,
              writer,
            }, attempt)
            if (!waiting.transitioned) {
              if (await isAgentTurnCancellationRequested(env.DB, userId, turnId)) continue
              logger.warn("[agent worker] lost lease before waiting_compile transition", { turnId })
              await writer.close()
              return
            }
            return
          }

          if (controlCallRequested.type === "complete") {
            const completeArgs = controlCallRequested.call.args
            const modelMessage = String(completeArgs.message || "Edits completed successfully.")
            // Atomically mark turn completed, insert final assistant message, and promote provider context
            const finishSuccess = await completeAgentTurn({
              env,
              userId,
              sessionId,
              turnId,
              leaseId,
              baseDraftVersion,
              stagedSnapshot,
              providerMessages,
              writer,
              modelMessage,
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
            return
          }
        }
      } else {
        // Provider returned text without tool calls
        const actualDiff = diffForSnapshot(stagedSnapshot)
        const isReadOnlyResponse = !isLikelyMutationRequest(turnUserRequest)
        if (!actualDiff.changed && isReadOnlyResponse) {
          const finishSuccess = await completeAgentTurn({
            env,
            userId,
            sessionId,
            turnId,
            leaseId,
            baseDraftVersion,
            stagedSnapshot,
            providerMessages,
            writer,
            modelMessage: response.textContent.trim() || "The document is already up to date.",
          })
          if (!finishSuccess) {
            if (await isAgentTurnCancellationRequested(env.DB, userId, turnId)) continue
            if (await hasPendingSteers(env.DB, userId, sessionId, turnId)) {
              await applyPendingSteersToWorker(env, userId, sessionId, turnId, providerMessages, writer)
              continue
            }
            logger.warn("[agent worker] failed to commit terminal text response", { turnId })
            await writer.close()
            return
          }
          return
        }

        if (!warnedForMissingComplete) {
          warnedForMissingComplete = true
          providerMessages.push({
            id: crypto.randomUUID(),
            turnId,
            role: "user",
            content: "You must call the complete tool to finish this turn and record your changes.",
            createdAt: Date.now(),
          })
          await emitActivity("warning", "Awaiting complete tool call...")
          continue
        } else {
          // Second time stopping without complete tool call -> fail with INCOMPLETE_AGENT_RUN
          await finishAgentTurn(env.DB, {
            userId,
            sessionId,
            turnId,
            leaseId,
            status: "failed",
            lastEventId: writer.lastEventId + 1,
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
    const waiting = await waitForContinuation({
      env,
      userId,
      sessionId,
      turnId,
      leaseId,
      baseDraftVersion,
      stagedSnapshot,
      providerMessages,
      writer,
    })
    if (!waiting.transitioned) {
      if (await isAgentTurnCancellationRequested(env.DB, userId, turnId)) {
        const cancelled = await finishAgentTurn(env.DB, { userId, sessionId, turnId, leaseId, status: "cancelled", lastEventId: writer.lastEventId + 1 })
        if (cancelled) await writer.sendEvent("turn_cancelled", { message: "Agent turn cancelled by user." })
      }
      logger.warn("[agent worker] lost lease before waiting_continue transition", { turnId })
      await writer.close()
      return
    }
  } catch (error) {
    logger.error("[agent worker] uncaught error in turn loop", { error: String(error), turnId })
    const normalized = normalizeAgentModelError(error)
    const finishSuccess = await finishAgentTurn(env.DB, {
      userId,
      sessionId,
      turnId,
      ...(leaseId ? { leaseId } : {}),
      status: "failed",
      lastEventId: writer.lastEventId + 1,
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
