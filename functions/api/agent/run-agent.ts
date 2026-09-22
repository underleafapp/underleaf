import type { Env } from "./types"
import type { BudgetReservation } from "../utils/budget"
import type { Logger } from "../utils/logger"
import { sanitizeMessages, boundProviderMessages, repairToolCallOrdering } from "./messages"
import { resolveAgentModelCandidates, normalizeAgentModelError } from "./model"
import { validateToolBatch, type AgentResumeInput } from "./tools"
import { hydrateImageReferences } from "./media"
import {
  acquireAgentTurnLease,
  finishAgentTurn,
  isAgentTurnCancellationRequested,
  renewAgentTurnLease,
} from "./turns"
import { hasPendingSteers } from "./steering"
import { settleBudget } from "../utils/budget"
import type { AgentSseWriter } from "./stream"
import type { CanonicalAttachment, DocumentSnapshotV2 } from "../../../src/types/agent-protocol"
import { isLikelyMutationRequest } from "./integrity"
import type { ProviderContextPayload, StagedSnapshotPayload } from "./artifact-store"
import { completeAgentTurn } from "./worker-completion"
import { applyPendingSteersToWorker } from "./worker-steering"
import { waitForCompile, waitForContinuation, waitForUser } from "./worker-wait"
import { diffForSnapshot } from "./snapshot-state"
import { createActivityEmitter } from "./worker-activity"
import {
  buildAgentSystemPrompt,
  createAssistantProviderMessage,
  createCompletionReminder,
  createRejectedToolMessage,
  createToolResultsMessage,
} from "./worker-messages"
import { streamAgentModelResponse } from "./worker-model-response"
import { initializeAgentWorker } from "./worker-initialization"
import { executeAgentToolBatch } from "./worker-tool-batch"
import { verifyStagedCompletion } from "./worker-verification"
import { cancelAgentWorker, failAgentWorker } from "./worker-terminal"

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

  // Activity is both a live SSE marker and a durable transcript entry. The
  // client can therefore show every tool step after a reconnect instead of
  // only whichever step happened most recently.
  const emitActivity = createActivityEmitter({ db: env.DB, userId, sessionId, turnId, writer, logger })

  const initialized = await initializeAgentWorker({
    env,
    userId,
    sessionId,
    turnId,
    baseDraftVersion,
    userPrompt,
    attachments,
    providerContextRef: params.providerContextRef,
    resumeInput,
    initialSnapshot: params.initialSnapshot,
    writer,
    logger,
    emitActivity,
  })
  if (!initialized.ok) {
    if (initialized.diagnostic) {
      logger.warn("[agent worker] execution initialization failed validation", {
        turnId,
        code: initialized.code,
        diagnostic: initialized.diagnostic,
      })
    }
    await finishAgentTurn(env.DB, {
      userId,
      sessionId,
      turnId,
      leaseId,
      status: "failed",
      lastEventId: writer.lastEventId + 1,
      errorCode: initialized.code,
      errorMessage: initialized.internalMessage ?? initialized.message,
    })
    await writer.sendEvent("turn_failed", {
      code: initialized.code,
      message: initialized.message,
      retryable: false,
    })
    await writer.close()
    return
  }
  let stagedSnapshot = initialized.snapshot
  const providerMessages = initialized.providerMessages
  const turnUserRequest = initialized.userRequest

  // Check for steering immediately upon starting or resuming
  await applyPendingSteersToWorker(env, userId, sessionId, turnId, providerMessages, writer)

  const modelCandidates = resolveAgentModelCandidates(modelPreference, userPlan, env)
  if (!modelCandidates.length) {
    await failAgentWorker({
      db: env.DB, userId, sessionId, turnId, leaseId, writer,
      code: "MODEL_UNAVAILABLE", message: "No AI provider models available.", retryable: true,
    })
    return
  }

  let step = 0
  let warnedForMissingComplete = false
  const imageCache = new Map<string, { data: string; contentType: string }>()

  while (step < MAX_STEPS) {
      // Check cancellation flag in DB
      if (await isAgentTurnCancellationRequested(env.DB, userId, turnId)) {
        await cancelAgentWorker({ db: env.DB, userId, sessionId, turnId, leaseId, writer })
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

      const systemPrompt = buildAgentSystemPrompt(stagedSnapshot, attachments)

      // A reconnect/steer can leave an older provider context with an orphan
      // tool result or an incomplete call group. Repair it at the provider
      // boundary so one corrupt history cannot make every model candidate
      // fail with a provider 400.
      const contextMessages = repairToolCallOrdering(boundProviderMessages(providerMessages))
      const hydratedMessages = await hydrateImageReferences(env.DB, env.DATA_BUCKET, userId, contextMessages, imageCache)
      const sanitized = sanitizeMessages(hydratedMessages)

      const { response, abortedReason } = await streamAgentModelResponse({
        env,
        userId,
        sessionId,
        turnId,
        candidates: modelCandidates,
        systemPrompt,
        messages: sanitized,
        userRequest: turnUserRequest,
        reasoningEffort,
        logger,
      })

      if (abortedReason === "cancel" || (await isAgentTurnCancellationRequested(env.DB, userId, turnId))) {
        await cancelAgentWorker({ db: env.DB, userId, sessionId, turnId, leaseId, writer })
        return
      }

      if (abortedReason === "steer") {
        await applyPendingSteersToWorker(env, userId, sessionId, turnId, providerMessages, writer)
        await emitActivity("steer", "Steering active run...")
        continue
      }

      if (!response) throw new Error("No provider response available")

      tokens += response.usage.totalTokens

      // Check cancellation again
      if (await isAgentTurnCancellationRequested(env.DB, userId, turnId)) {
        await cancelAgentWorker({ db: env.DB, userId, sessionId, turnId, leaseId, writer })
        return
      }

      providerMessages.push(createAssistantProviderMessage(turnId, response))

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
          providerMessages.push(createRejectedToolMessage(
            turnId,
            response.toolCalls,
            "Steering instruction received before tool execution; tool cancelled.",
          ))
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
          providerMessages.push(createRejectedToolMessage(turnId, response.toolCalls, validation.error))
          await emitActivity("warning", "Self-correcting tool call sequence...")
          continue
        }

        const batch = await executeAgentToolBatch({
          calls: validation.calls,
          snapshot: stagedSnapshot,
          baseDraftVersion,
          baseDraftDigest,
          userRequest: turnUserRequest,
          bucket: env.DATA_BUCKET,
          userId,
          sessionId,
          turnId,
          emitActivity,
        })
        stagedSnapshot = batch.snapshot
        const toolResults = batch.toolResults
        let controlCallRequested = batch.controlCall
        providerMessages.push(createToolResultsMessage(turnId, toolResults))

        // Deterministic digest checks above prevent false-success no-ops. The
        // critic is a secondary request-vs-document semantic check and fails open.
        if (controlCallRequested?.type === "complete" && turnUserRequest.trim()) {
          const verification = await verifyStagedCompletion({
            candidate: modelCandidates[0], env, userRequest: turnUserRequest,
            snapshot: stagedSnapshot, turnId, logger, emitActivity,
          })
          tokens += verification.tokens
          if (verification.error) {
            const result = toolResults.find((item) => item.toolCallId === controlCallRequested?.call.toolCallId)
            if (result) result.output = { type: "json", value: { ok: false, error: verification.error } }
            controlCallRequested = null
            await emitActivity("warning", "The final document needs another edit; asking the agent to repair it.").catch(() => undefined)
          }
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
          providerMessages.push(createCompletionReminder(turnId))
          await emitActivity("warning", "Awaiting complete tool call...")
          continue
        } else {
          // Second time stopping without complete tool call -> fail with INCOMPLETE_AGENT_RUN
          await failAgentWorker({
            db: env.DB, userId, sessionId, turnId, leaseId, writer,
            code: "INCOMPLETE_AGENT_RUN", message: "The agent stopped without completing its task.", retryable: true,
          })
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
