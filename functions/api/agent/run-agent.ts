import type { Session, Env, Provider, StreamChunk, AgentMode } from "./types"
import type { BudgetReservation } from "../utils/budget"
import type { Logger } from "../utils/logger"
import { sanitizeMessages, compactPastSetBlocks, extractCleanTitle, generateAccomplishmentSummary, classifyTask, repairToolCallOrdering } from "./messages"
import { streamOpenAI, streamGemini, selectProvider, getApiKeys, getDefaultModel, generatePlanningText, verifyDocumentState, type VerificationResult } from "./model"
import { TOOL_DEFINITIONS, executeTool, type ToolResult } from "./tools"
import { saveSession, pruneSessions } from "./session"
import { SYSTEM_PROMPT, PLAN_ONLY_SYSTEM_PROMPT, PLANNING_SYSTEM_PROMPT } from "./prompts"
import { CONTINUATION_TOKEN_TTL_MS, MAX_AUTO_CONTINUATIONS } from "./constants"

interface RunAgentParams {
  env: Env
  session: Session
  userId: string
  send: (data: unknown) => Promise<void>
  writer: WritableStreamDefaultWriter
  userPlan: string
  mode?: AgentMode
  logger: Logger
  modelPreference: string
  reasoningEffort?: string
  budgetReservation?: BudgetReservation
  skipTotalSettlement?: boolean
  clientSignal?: AbortSignal
  overallTimeoutMs?: number
}

const MAX_STEPS_SIMPLE = 6
const MAX_STEPS_COMPLEX = 16
const MAX_STEPS_APPROVAL = 20
const MAX_STEPS_ERROR_EXEMPTION = true
const OVERALL_TIMEOUT_MS = 180_000
const MAX_VERIFICATION_ATTEMPTS = 2
const MAX_LESSONS = 12

function toBase64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes)
  let binary = ""
  const chunkSize = 0x8000
  for (let offset = 0; offset < view.length; offset += chunkSize) {
    binary += String.fromCharCode(...view.subarray(offset, Math.min(offset + chunkSize, view.length)))
  }
  return btoa(binary)
}

async function materializeImageReferences(session: Session, env: Env, userId: string, logger: Logger): Promise<void> {
  if (!env.DATA_BUCKET) return

  for (const message of session.messages) {
    if (message.role !== "user" || !Array.isArray(message.content)) continue
    for (const part of message.content) {
      if (part?.type !== "image_ref" || typeof part.url !== "string") continue
      try {
        const pathname = new URL(part.url, "https://underleaf.local").pathname
        const uploadId = pathname.match(/^\/api\/uploads\/([0-9a-f-]{36})$/i)?.[1]
        if (!uploadId) continue
        const row = await env.DB.prepare(
          "SELECT r2_key FROM uploads WHERE id = ? AND user_id = ? AND type = ?",
        ).bind(uploadId, userId, "chat-image").first<{ r2_key: string }>()
        if (!row?.r2_key) continue
        const object = await env.DATA_BUCKET.get(row.r2_key)
        if (!object) continue
        const contentType = part.contentType || object.httpMetadata?.contentType || "image/jpeg"
        part.type = "image_data"
        part.data = `data:${contentType};base64,${toBase64(await object.arrayBuffer())}`
      } catch (error) {
        logger.warn("Failed to materialize chat image for Luna", { error })
      }
    }
  }
}

export async function runAgentLoop(params: RunAgentParams): Promise<void> {
  const { env, session, userId, send, writer, userPlan, mode = "build", logger, modelPreference, reasoningEffort, budgetReservation, skipTotalSettlement, clientSignal } = params
  const overallTimeoutMs = params.overallTimeoutMs ?? OVERALL_TIMEOUT_MS

  await materializeImageReferences(session, env, userId, logger)

  const initialBlocks = JSON.stringify(session.blocks)
  const initialTitle = session.title
  const initialPdfOptions = JSON.stringify(session.pdfOptions)
  const initialMessagesLength = session.messages.length

  const hasServerOpenAIKey = !!(typeof env.OPENAI_API_KEYS === "string" ? env.OPENAI_API_KEYS : env.OPENAI_API_KEY)
  const hasServerGeminiKey = !!(typeof env.GEMINI_API_KEYS === "string" ? env.GEMINI_API_KEYS : env.GEMINI_API_KEY)
  let provider: Provider
  let modelName: string
  const selected = selectProvider(modelPreference, {
    hasOpenAI: hasServerOpenAIKey,
    hasGemini: hasServerGeminiKey,
    hasDeepSeek: false,
    userPlan,
  })
  provider = selected.provider
  modelName = selected.modelName || getDefaultModel(provider, false, env)
  const keys = getApiKeys(env, provider)

  if (keys.length === 0) {
    throw new Error("No API keys available for " + provider)
  }

  let apiKeyIndex = 0
  let totalTokensUsed = 0
  let docEditedInTurn = false
  let stepCount = 0
  let errorStepCount = 0
  let consecutiveErrorCount = 0
  let verificationAttempts = 0
  let retriedWithoutToolChoice = false
  let retriedAfterRepair = false
  let stopReason: "timeout" | "step_limit" | "tool_error_limit" | "model_stopped" | undefined
  let pendingQuestion: { question: string; options?: string[]; allowCustom: boolean } | null = null
  let pendingComplete: { message: string; blocks: unknown[]; title: string; pdfOptions: Record<string, unknown>; sessionTitle: string } | null = null
  let pendingCompileRequest = false

  const getCurrentKey = () => keys[Math.min(apiKeyIndex, keys.length - 1)]

  const overallAbortController = new AbortController()
  const overallTimeoutId = setTimeout(() => overallAbortController.abort(), overallTimeoutMs)

  if (clientSignal) {
    if (clientSignal.aborted) {
      overallAbortController.abort()
    } else {
      clientSignal.addEventListener("abort", () => overallAbortController.abort(), { once: true })
    }
  }

  try {
    const lastUserMessage = [...session.messages].reverse().find(
      m => m.role === "user" && (
        Array.isArray(m.content)
        || (typeof m.content === "string" && !m.content.startsWith("SYSTEM"))
      ),
    )
    const lastUserMsgContent = typeof lastUserMessage?.content === "string"
      ? lastUserMessage.content
      : lastUserMessage?.content
        ?.filter((part) => part.type === "text")
        .map((part) => part.text ?? "")
        .join("\n")
    const taskComplexity = classifyTask(lastUserMsgContent, (session.blocks ?? []).length, session.messages)

    // Dynamic step budget based on complexity
    let maxSteps: number
    if (taskComplexity === "complex") maxSteps = MAX_STEPS_COMPLEX
    else if (taskComplexity === "approval") maxSteps = MAX_STEPS_APPROVAL
    else maxSteps = MAX_STEPS_SIMPLE

    const budgetStatus = budgetReservation
      ? await import("../utils/budget").then(({ getBudgetStatus }) => getBudgetStatus(env, userId, userPlan)).catch(() => null)
      : null

    const budgetRemaining = budgetStatus
      ? Math.min(budgetStatus.userRemaining, budgetStatus.userDailyRemaining ?? Infinity)
      : 0

    // Send model info
    await send({
      type: "model_info",
      model: modelName,
      provider,
      budget_remaining: budgetRemaining,
      complexity: taskComplexity,
      max_steps: maxSteps,
    }).catch(() => {
      logger.warn("[agent] failed to send model_info (client may have disconnected)")
    })

    let currentMessages = [...session.messages]
    let planText = ""

    // Planning phase — run for all document-editing tasks in Build mode, and
    // for every request in Plan mode. Plan mode returns before the tool loop.
    const isDocumentTask = taskComplexity !== "simple"
    if (mode === "plan" || isDocumentTask) {
      try {
        const planBlockSummary = formatBlockSummary(session.blocks ?? [])
        const sanitizedPlanMsgs = sanitizeMessages(currentMessages)
        const compactedPlanMsgs = compactPastSetBlocks(sanitizedPlanMsgs, session.blocks ?? [])
        const preparedPlanMsgs = compactedPlanMsgs

        planText = await generatePlanningText(
          provider,
          modelName,
          mode === "plan" ? PLAN_ONLY_SYSTEM_PROMPT : PLANNING_SYSTEM_PROMPT,
          [
            ...preparedPlanMsgs,
            { role: "user", content: `CURRENT DOCUMENT STATE:\nBlocks: ${JSON.stringify(planBlockSummary)}\n\nBased on the conversation history above, produce the step-by-step execution plan.` },
          ],
          getCurrentKey(),
          overallAbortController.signal,
          (tokens) => { totalTokensUsed += tokens },
        )
        logger.info("[PLAN]", { plan: planText.slice(0, 1000) })
      } catch (err) {
        logger.warn("Planning phase failed, continuing without plan", { error: err })
      }
    }

    if (mode === "plan") {
      const plan = planText.trim() || "I couldn’t create a plan for this request. Please try again."
      await send({ type: "plan", content: plan, sessionId: session.id }).catch(() => {
        logger.warn("[agent] failed to send plan")
      })
      session.messages.push({ role: "assistant", content: plan })
      session.status = "waiting"
      session.updatedAt = Date.now()

      if (budgetReservation) {
        const { settleBudget } = await import("../utils/budget")
        await settleBudget(env, userPlan, userId, 50_000, totalTokensUsed, { skipTotal: skipTotalSettlement })
      }

      const saved = await saveSession(env.DB, userId, session, logger)
      if (!saved) {
        await send({
          type: "persistence_error",
          message: "I couldn’t confirm that the plan was saved. Please try again manually.",
        }).catch(() => { logger.warn("[agent] failed to send plan persistence error") })
      }
      await pruneSessions(env.DB, userId, userPlan).catch((error) => {
        logger.warn("[agent] failed to prune sessions after plan", { error })
      })
      await send({ type: "plan_complete", sessionId: session.id }).catch(() => {
        logger.warn("[agent] failed to send plan_complete")
      })
      return
    }

    const effectiveStepCount = () => stepCount - errorStepCount

    while (effectiveStepCount() < maxSteps && session.status !== "waiting" && session.status !== "complete") {
      if (overallAbortController.signal.aborted) {
        // Client disconnect must still surface as an abort; a provider/overall
        // timeout instead ends the turn gracefully so the tail logic can
        // persist progress and tell the user what happened.
        if (clientSignal?.aborted) throw new Error("AGENT_ABORTED")
        stopReason = "timeout"
        logger.warn("Overall timeout reached, breaking loop")
        break
      }
      stepCount++
      let stepHadError = false

      // Build dynamic system prompt
      const blockSummary = formatBlockSummary(session.blocks ?? [])
      const typeSummary = summarizeTypeCounts(session.blocks ?? [])
      const lastUserMsg = [...currentMessages].reverse()
        .find((m) => m.role === "user" && (typeof m.content !== "string" || !m.content.startsWith("SYSTEM")))?.content
      const userRequest = typeof lastUserMsg === "string" ? lastUserMsg.trim() : ""

      const defaultsStr = session.blockDefaults
        ? Object.entries(session.blockDefaults).map(([type, fields]) => `  ${type}: ${JSON.stringify(fields)}`).join("\n")
        : "  (none set)"

      const systemPrompt = SYSTEM_PROMPT + "\n\n" +
        "CURRENT DOCUMENT STATE:\n" +
        "Title: " + session.title + "\n" +
        "PDF Options: " + JSON.stringify(session.pdfOptions) + "\n" +
        "Blocks: " + typeSummary + " (" + (session.blocks ?? []).length + " total)\n" +
        "Block IDs: " + JSON.stringify(blockSummary) + "\n\n" +
        "TASK CHECKLIST (copy this into your response and tailor specific action items for this request):\n" +
        "User Request: \"" + userRequest.slice(0, 2000) + "\"\n" +
        "Required actions (plan specific tasks then tick off):\n" +
        "- [ ] Inspect existing document blocks\n" +
        "- [ ] Plan specific edits for this request\n" +
        "- [ ] Execute block operations\n" +
        "- [ ] Verify requirements and call complete()\n\n" +
        "Important Context:\n" +
        "- The user can see the blocks and the generated PDF.\n" +
        "- Use the block summaries above to know which IDs exist and what content they hold. 'preview' fields are abbreviated (whitespace collapsed, truncated) — call readBlock/readBlocks for verbatim content, especially before patchBlockContent.\n" +
        "- BATCH READING: Do NOT call 'readBlock' repeatedly. Always call 'readBlocks()' to inspect multiple blocks at once.\n" +
        "- If you need to know what content is in a block, call 'readBlock' or 'readBlocks' first before editing.\n" +
        "- setBlocks is for NEW DOCUMENTS only. On existing docs with code/image/math blocks, use addBlock/insertBlock/updateBlock.\n" +
        "- INSERTING HEADINGS: Use insertBlock(type, targetBlockId, position: 'before'). One call per heading.\n" +
        "- BEFORE reorderBlocks: Call readBlocks() with no filter to get ALL block IDs.\n" +
        "- NEVER hallucinate block types.\n" +
        "- UNIQUE CONTENT: Every block must have unique content. No duplication across blocks.\n" +
        "- Build/modify blocks FIRST before calling setTitle.\n" +
        "- USER DEFAULTS: " + defaultsStr +
        (session.lessons?.length
          ? "\n\nLESSONS LEARNED (from past mistakes — do not repeat them):\n- " + session.lessons.join("\n- ")
          : "") +
        (planText ? "\n\nEXECUTION PLAN (follow this plan step by step):\n" + planText : "")

      // Prepare messages
      const sanitized = sanitizeMessages(currentMessages)
      const compacted = compactPastSetBlocks(sanitized, session.blocks ?? [])
      const preparedMessages = compacted

      let stepToolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }> = []
      let stepUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
      let stepTextContent = ""
      let stepReasoningText = ""

      // Unified tool definitions for the provider
      const tools = TOOL_DEFINITIONS.filter(t => t.name !== "complete" || effectiveStepCount() < maxSteps)

      logger.info("[STEP " + stepCount + "]", {
        provider,
        model: modelName,
        userPlan,
        blockCount: (session.blocks ?? []).length,
        messageCount: preparedMessages.length,
        userRequest: userRequest.slice(0, 200),
      })

      const onChunk = async (chunk: StreamChunk) => {
        if (chunk.type === "text") {
          await send({ type: "text", content: chunk.content, sessionId: session.id }).catch(() => { logger.warn("[agent] failed to send text chunk") })
        }
        if (chunk.type === "reasoning") {
          await send({ type: "reasoning", content: chunk.content, sessionId: session.id }).catch(() => { logger.warn("[agent] failed to send reasoning chunk") })
        }
      }

      try {
        const result = provider === "openai" || provider === "deepseek"
          ? await streamOpenAI({
              provider,
              modelName,
              systemPrompt,
              messages: preparedMessages,
              tools,
              apiKey: getCurrentKey(),
              signal: overallAbortController.signal,
              logger,
              onChunk,
              reasoningEffort,
              forceToolChoice: isDocumentTask && !retriedWithoutToolChoice,
            })
          : await streamGemini({
              provider: "gemini",
              modelName,
              systemPrompt,
              messages: preparedMessages,
              tools,
              apiKey: getCurrentKey(),
              signal: overallAbortController.signal,
              logger,
              onChunk,
              reasoningEffort,
              forceToolChoice: isDocumentTask,
            })

        stepToolCalls = result.toolCalls
        stepUsage = result.usage
        totalTokensUsed += result.usage.totalTokens
        stepTextContent = result.textContent
        stepReasoningText = result.reasoningText || ""
      } catch (err: any) {
        logger.error("Stream error", { error: err, step: stepCount, userPlan, provider, model: modelName, sessionId: session.id })

        const errStatus = err?.status as number | undefined
        const errMessage = err?.message ?? ""
        // Cloudflare edge errors (520-527, e.g. "error code: 524" origin
        // timeouts) mean the provider's backend failed mid-request. They are
        // transient — rotate keys and fall back instead of killing the turn.
        const isCloudflareEdgeError = (errStatus !== undefined && errStatus >= 520 && errStatus <= 527)
          || /"code":52[0-7]/.test(errMessage)
          || /error code: 52[0-7]/.test(errMessage)
        const isRateLimited = errStatus === 429 || errMessage.includes("429") || errMessage.includes("rate limit") || errMessage.includes("overloaded")
        // Per-call silence deadlines (model.ts) surface as MODEL_TIMEOUT /
        // abort-like errors while the overall turn is still healthy.
        const isTurnAborted = err?.name === "AbortError" && overallAbortController.signal.aborted
        const isPerCallTimeout = !isTurnAborted && (
          err?.name === "MODEL_TIMEOUT" || err?.name === "TimeoutError" || err?.name === "APIConnectionTimeoutError" ||
          errMessage === "MODEL_TIMEOUT" || errMessage.includes("timed out") || errMessage.includes("timeout")
        )
        const isUnavailable = errStatus === 503 || errMessage.includes("503") || errMessage.includes("unavailable") || isCloudflareEdgeError || isPerCallTimeout
        // DeepSeek 400s when the reasoning_content round-trip is incomplete
        // (e.g. sessions started before DeepSeek support). Rotating keys won't
        // fix that — fall back to Gemini instead of bricking the session.
        const isDeepSeekFormatError = provider === "deepseek" && (errStatus === 400 || errMessage.includes("400"))
        // The provider rejected the message history's tool-call ordering (an
        // assistant tool_calls message not immediately followed by its tool
        // results, or an orphan tool message). The history is corrupted —
        // repair it in place and retry the step once; key rotation / provider
        // fallback can't help because they resend the same broken history.
        const isToolOrderingError = errStatus === 400 && (
          /assistant message with ['"]tool_calls['"] must be followed by tool messages/i.test(errMessage) ||
          /messages with role ['"]tool['"] must be a response to a preceeding message/i.test(errMessage) ||
          /tool_calls? must be.*followed by tool messages?/i.test(errMessage) ||
          /function call must immediately precede function response/i.test(errMessage)
        )

        if (isToolOrderingError && !retriedAfterRepair) {
          retriedAfterRepair = true
          const repaired = repairToolCallOrdering(currentMessages)
          // Keep the two arrays separate (they are pushed to in tandem) while
          // sharing the same message objects.
          currentMessages = repaired
          session.messages = [...repaired]
          logger.warn("Provider rejected tool-call ordering — repaired message history and retrying step", { step: stepCount, userPlan, provider, model: modelName, error: errMessage })
          stepCount-- // retry this step
          continue
        }

        if (isRateLimited || isUnavailable || isDeepSeekFormatError) {
          if ((isRateLimited || isUnavailable) && apiKeyIndex < keys.length) {
            apiKeyIndex++
            logger.info("Provider unavailable, rotating to next key", { keyIndex: apiKeyIndex, provider })
            stepCount-- // retry this step
            continue
          }
          // DeepSeek rejects tool_choice:"required" (400 "Thinking mode does
          // not support this tool_choice"). Retry the step once with auto tool
          // choice instead of detouring to Gemini — the system prompt already
          // demands tool use, and DeepSeek's docs show thinking + tools on auto.
          if (isDeepSeekFormatError && /tool.?choice/i.test(errMessage) && !retriedWithoutToolChoice) {
            retriedWithoutToolChoice = true
            logger.info("DeepSeek rejected tool_choice: required — retrying step with auto tool choice", { step: stepCount })
            stepCount-- // retry this step
            continue
          }
          // Gemini is the shared fallback for server OpenAI/DeepSeek failures.
          // Do not route a failed Gemini request back to itself.
          const altProvider: Provider = "gemini"
          const altKeys = provider !== "gemini" ? getApiKeys(env, altProvider) : []
          // Active premium routing is pinned to Luna. The DeepSeek branch is
          // retained only for legacy low-level compatibility tests/sessions;
          // the request handler rejects new DeepSeek selections.
          if ((userPlan !== "premium" || provider === "deepseek") && altKeys.length > 0) {
            logger.info(`${provider} keys exhausted, falling back to ${altProvider}`)
            const altResult = await streamGemini({
              provider: "gemini",
              modelName: getDefaultModel("gemini", false, env),
              systemPrompt,
              messages: preparedMessages,
              tools,
              apiKey: altKeys[0],
              signal: overallAbortController.signal,
              logger,
              onChunk,
              reasoningEffort,
              forceToolChoice: isDocumentTask,
            })
            stepToolCalls = altResult.toolCalls
            stepUsage = altResult.usage
            totalTokensUsed += altResult.usage.totalTokens
            stepTextContent = altResult.textContent
            stepReasoningText = altResult.reasoningText || ""
          } else {
            throw new Error(isRateLimited ? "MODEL_RATE_LIMITED" : "MODEL_UNAVAILABLE")
          }
        } else {
          throw err
        }
      }

      if (overallAbortController.signal.aborted) {
        if (clientSignal?.aborted) throw new Error("AGENT_ABORTED")
        stopReason = "timeout"
        logger.warn("Overall timeout reached, breaking loop")
        break
      }

      // Handle tool calls
      let madeToolCall = false
      let askedUser = false
      let completed = false
      const toolResults = new Map<string, ToolResult>()

      for (const tc of stepToolCalls) {
        madeToolCall = true

        if (tc.name === "askUser") {
          // If the user already approved this turn, do NOT pause execution for approval
          if (taskComplexity === "approval") {
            await send({
              type: "text",
              content: "[Continuing with approved plan] " + (tc.args.question as string || ""),
              sessionId: session.id,
            }).catch(() => { logger.warn("[agent] failed to send approved plan text") })
            // Add a synthetic tool result and keep going
            toolResults.set(tc.id, { toolName: "askUser", success: true })
            continue
          }
          askedUser = true
          const question = (tc.args.question as string) || "Please provide more information."
          const options = tc.args.options as string[] | undefined
          session.status = "waiting"
          pendingQuestion = {
            question,
            options: options?.length ? options : undefined,
            allowCustom: tc.args.allowCustom ?? true,
          }
          // Add a synthetic tool result so the message history stays valid
          toolResults.set(tc.id, { toolName: "askUser", success: true, state: { status: "waiting" } as any })
          break
        }

        if (tc.name === "complete") {
          tc.args._docEditedInTurn = docEditedInTurn
          tc.args._turnStartIndex = initialMessagesLength

          // Critic gate: before accepting completion, verify the work against
          // the user's request using the provider's cheap model. Bounded to
          // MAX_VERIFICATION_ATTEMPTS re-checks, then accept regardless so a
          // strict critic can never trap the loop. Runs even when no doc edits
          // happened this turn — "completed without doing anything" is a real
          // failure mode and must be caught.
          if (verificationAttempts < MAX_VERIFICATION_ATTEMPTS) {
            let verify: VerificationResult = { ok: true, issues: [] }
            let criticError: unknown = null
            try {
              const showChangesResult = executeTool("showChanges", { reasoning: "pre-completion verification" }, session, initialBlocks)
              const changesSummary = showChangesResult.success && typeof showChangesResult.state?.diff === "string"
                ? showChangesResult.state.diff
                : "(no changes summarized)"
              const blocksSummary = JSON.stringify(formatBlockSummary(session.blocks ?? []))
              verify = await verifyDocumentState(
                provider,
                env,
                userRequest,
                changesSummary,
                blocksSummary,
                getCurrentKey(),
                overallAbortController.signal,
                (tokens) => { totalTokensUsed += tokens },
              )
            } catch (err) {
              criticError = err
              logger.warn("[VERIFY] critic call failed, accepting completion", { error: err })
            }

            if (!criticError && !verify.ok && verify.issues.length > 0) {
              verificationAttempts++
              const issuesText = verify.issues.join("; ")
              logger.info("[VERIFY] rejected, requesting fixes", { issues: issuesText, attempt: verificationAttempts })
              const rejection = "Verification failed: " + issuesText
              await send({ type: "tool_error", toolName: "complete", error: rejection }).catch(() => { logger.warn("[agent] failed to send verification rejection") })
              toolResults.set(tc.id, { toolName: "complete", success: false, error: rejection })
              addLesson(session, `complete() was rejected by verification: ${issuesText}`)
              const feedback = {
                role: "user" as const,
                content: `SYSTEM: Your completion was checked against the user's request and failed verification: ${issuesText} Fix these issues with the appropriate tools, then call complete() again.`,
              }
              currentMessages.push(feedback)
              session.messages.push(feedback)
              continue
            }
          }

          completed = true
          const result = executeTool("complete", tc.args, session, initialBlocks)
          toolResults.set(tc.id, result)
          if (result.success) {
            let summary = "Document completed"
            try {
              summary = await generateAiSessionSummary(session.messages)
            } catch (err) {
              logger.warn("[agent] failed to generate session summary, using fallback title", { error: err })
            }
            session.title = summary
            pendingComplete = {
              message: (tc.args.message as string) || "Document completed!",
              blocks: session.blocks,
              title: session.title,
              sessionTitle: summary,
              pdfOptions: session.pdfOptions,
            }
          } else {
            await send({ type: "tool_error", toolName: "complete", error: result.error }).catch(() => { logger.warn("[agent] failed to send complete error") })
          }
          break
        }

        if (tc.name === "compileDocument") {
          session.status = "waiting"
          pendingCompileRequest = true
          break
        }

        // Regular document-editing tool
        const result = executeTool(tc.name, tc.args, session, initialBlocks)
        toolResults.set(tc.id, result)

        if (result.success) {
          docEditedInTurn = true
          consecutiveErrorCount = 0
          await send({
            type: "tool_call",
            name: tc.name,
            args: tc.args,
          }).catch(() => { logger.warn("[agent] failed to send tool_call") })

          if (result.state) {
            await send({ type: "state_update", ...result.state }).catch(() => { logger.warn("[agent] failed to send state_update") })
          }

          logger.info("[TOOL] " + tc.name, {
            args: JSON.stringify(tc.args).slice(0, 500),
            blockCount: session.blocks?.length,
          })
        } else {
          stepHadError = true
          await send({
            type: "tool_error",
            toolName: tc.name,
            error: result.error,
          }).catch(() => { logger.warn("[agent] failed to send tool_error") })

          addLesson(session, deriveLesson(tc.name, result.error))

          const errorFeedback = {
            role: "user",
            content: `SYSTEM: Tool "${tc.name}" reported an error: ${result.error}. Please acknowledge the issue and retry with a corrected approach.`
          }
          currentMessages.push(errorFeedback)
          session.messages.push(errorFeedback)
        }
      }

      // Error steps don't count toward the step budget
      if (stepHadError) {
        consecutiveErrorCount++
        if (MAX_STEPS_ERROR_EXEMPTION) errorStepCount++
        if (consecutiveErrorCount >= 3) {
          logger.warn("3 consecutive error steps, breaking loop to prevent infinite retries")
          stopReason = "tool_error_limit"
          break
        }
      } else {
        consecutiveErrorCount = 0
      }

      // Preserve assistant response in session history
      if (stepToolCalls.length > 0) {
        // Tool-call response
        const assistantMessage = buildAssistantMessage(stepToolCalls, provider === "deepseek" ? stepReasoningText : "")
        if (assistantMessage) {
          session.messages.push(assistantMessage)
          currentMessages.push(assistantMessage)
        }

        // Append tool result messages with actual execution results
        const toolResultMessages = buildToolResultMessages(stepToolCalls, toolResults)
        for (const msg of toolResultMessages) {
          session.messages.push(msg)
          currentMessages.push(msg)
        }
      } else if (stepTextContent.trim() || (provider === "deepseek" && stepReasoningText)) {
        // Text-only response (conversational) — save to history. DeepSeek
        // turns store the reasoning as a part so it can be passed back in
        // every subsequent request (required while tools are in play).
        const textMessage = provider === "deepseek"
          ? {
              role: "assistant" as const,
              content: [
                ...(stepReasoningText ? [{ type: "reasoning", text: stepReasoningText }] : []),
                { type: "text", text: stepTextContent },
              ],
            }
          : { role: "assistant" as const, content: stepTextContent }
        session.messages.push(textMessage)
        currentMessages.push(textMessage)
      }

      logger.info("[STEP " + stepCount + " DONE]", {
        toolCalls: stepToolCalls.map(t => t.name).join(", "),
        blockCount: (session.blocks ?? []).length,
        status: session.status,
        tokensUsed: stepUsage.totalTokens,
        totalTokensUsed,
      })

      if (askedUser || completed || session.status === "waiting") break

      if (!madeToolCall) {
        // Text-only response — treat as conversational and break regardless
        // (tool_choice:required handles document-task enforcement)
        logger.info("Conversational response, breaking loop")
        stopReason = "model_stopped"
        break
      }
    }

    if (!stopReason && session.status !== "waiting" && session.status !== "complete" && effectiveStepCount() >= maxSteps) {
      stopReason = "step_limit"
    }

    if (budgetReservation) {
      const { settleBudget } = await import("../utils/budget")
      await settleBudget(env, userPlan, userId, 50_000, totalTokensUsed, { skipTotal: skipTotalSettlement })
    }

    let pendingContinuation: { token: string; reason: "step_limit" | "timeout" } | null = null
    let pendingRecoveryQuestion: string | null = null
    const hasChanges = JSON.stringify(session.blocks) !== initialBlocks ||
      session.title !== initialTitle ||
      JSON.stringify(session.pdfOptions) !== initialPdfOptions

    if (session.status !== "waiting" && session.status !== "complete") {
      session.status = "waiting"
      if ((stopReason === "timeout" || stopReason === "step_limit") && hasChanges &&
          (session.agentContinuationCount ?? 0) < MAX_AUTO_CONTINUATIONS) {
        const token = crypto.randomUUID()
        const reason = stopReason
        session.agentContinuationToken = token
        session.agentContinuationReason = reason
        session.agentContinuationExpiresAt = Date.now() + CONTINUATION_TOKEN_TTL_MS
        session.agentContinuationClaimId = null
        session.agentContinuationClaimedUntil = null
        session.messages.push({
          role: "user",
          content: "SYSTEM: The previous execution window ended after partial progress. Continue the original user request from the current document state. Do not repeat successful edits; inspect the current state and finish and verify the requested work.",
        })
        pendingContinuation = { token, reason }
      } else if (stopReason === "timeout" || stopReason === "step_limit") {
        session.agentContinuationToken = null
        session.agentContinuationReason = null
        session.agentContinuationExpiresAt = null
        session.agentContinuationClaimId = null
        session.agentContinuationClaimedUntil = null
        pendingRecoveryQuestion = hasChanges
          ? "I made partial progress but couldn’t safely finish this turn. You can ask me to continue."
          : "I couldn’t get enough processing time to start this request. Please try again."
      } else if (stopReason === "tool_error_limit") {
        pendingRecoveryQuestion = hasChanges
          ? "I made partial progress but hit repeated tool errors. Please ask me to continue and I’ll try a different approach."
          : "I hit repeated tool errors before making progress. Please try again."
      } else if (stopReason === "model_stopped") {
        pendingRecoveryQuestion = hasChanges
          ? "I stopped before finishing the requested edits. You can ask me to continue."
          : "I stopped before making the requested edits. Please try again."
      }
    }

    if (session.status === "complete") {
      if (!session.title || session.title === "Untitled Chat") {
        session.title = generateAccomplishmentSummary(session)
      }
      session.agentContinuationToken = null
      session.agentContinuationReason = null
      session.agentContinuationExpiresAt = null
      session.agentContinuationClaimId = null
      session.agentContinuationClaimedUntil = null
    }

    // An intentional question or compilation wait is a terminal state for
    // this execution. Do not leave an old continuation token visible or
    // claimable while the user is expected to respond or compile.
    if (pendingQuestion || pendingCompileRequest) {
      session.agentContinuationToken = null
      session.agentContinuationReason = null
      session.agentContinuationExpiresAt = null
      session.agentContinuationClaimId = null
      session.agentContinuationClaimedUntil = null
    }

    session.updatedAt = Date.now()
    const saved = await saveSession(env.DB, userId, session, logger)
    if (!saved) {
      await send({
        type: "persistence_error",
        message: "I couldn’t confirm that the latest agent progress was saved. Please keep this tab open and try again manually.",
      }).catch(() => { logger.warn("[agent] failed to send persistence error") })
      return
    }

    if (pendingComplete) {
      await send({
        type: "complete",
        message: pendingComplete.message,
        blocks: pendingComplete.blocks,
        title: pendingComplete.title,
        sessionTitle: pendingComplete.sessionTitle,
        pdfOptions: pendingComplete.pdfOptions,
      }).catch(() => { logger.warn("[agent] failed to send complete") })
    } else if (pendingQuestion) {
      await send({
        type: "question",
        question: pendingQuestion.question,
        options: pendingQuestion.options,
        allowCustom: pendingQuestion.allowCustom,
      }).catch(() => { logger.warn("[agent] failed to send question") })
    } else if (pendingCompileRequest) {
      await send({
        type: "compile_request",
        blocks: session.blocks,
        title: session.title,
        pdfOptions: session.pdfOptions,
      }).catch(() => { logger.warn("[agent] failed to send compile_request") })
    } else if (pendingContinuation) {
      await send({
        type: "continuation_available",
        reason: pendingContinuation.reason,
        continuationToken: pendingContinuation.token,
        message: "I made partial progress and reached this turn’s safe processing limit. I’m continuing from the saved document state.",
      }).catch(() => { logger.warn("[agent] failed to send continuation availability") })
    } else if (pendingRecoveryQuestion) {
      await send({
        type: "question",
        question: pendingRecoveryQuestion,
        options: ["Continue"],
        allowCustom: true,
      }).catch(() => { logger.warn("[agent] failed to send recovery question") })
    }

    if (session.status === "complete") {
      await pruneSessions(env.DB, userId, userPlan)
    }

    logger.info("[AGENT FINISHED]", {
      totalTokens: totalTokensUsed,
      steps: stepCount,
      model: modelName,
      provider,
      userPlan,
      status: session.status,
      blockCount: (session.blocks ?? []).length,
    })

  } catch (err: any) {
    logger.error("Agent loop error", { error: err, userPlan, provider, model: modelName, sessionId: session.id })
    // Persist whatever progress survived the failure so a provider error can't
    // wipe the session (blocks, messages, lessons). Skipped on client
    // disconnect — there is nothing to resume.
    if (err?.message !== "AGENT_ABORTED") {
      try {
        if (session.status === "active") session.status = "waiting"
        // Repair tool-call ordering before persisting so a corrupted history
        // can't keep the session bricked (see isToolOrderingError).
        session.messages = repairToolCallOrdering(session.messages)
        session.updatedAt = Date.now()
        const savedAfterError = await saveSession(env.DB, userId, session, logger)
        if (!savedAfterError) {
          await send({
            type: "persistence_error",
            message: "I couldn’t confirm that the latest agent progress was saved after an error. Please try again manually.",
          }).catch(() => { logger.warn("[agent] failed to send persistence error after agent error") })
        }
      } catch (saveErr) {
        logger.warn("[agent] failed to save session after error", { error: saveErr })
      }
    }
    if (budgetReservation) {
      const { settleBudget } = await import("../utils/budget")
      // Settle with whatever tokens were actually consumed before the error,
      // so a mid-stream failure can't silently refund or over-charge the budget
      await settleBudget(env, userPlan, userId, 50_000, totalTokensUsed, { skipTotal: skipTotalSettlement }).catch(() => { logger.warn("[agent] failed to settle budget on error") })
    }
    throw err

  } finally {
    clearTimeout(overallTimeoutId)
    if (!writer.locked) {
      await writer.close().catch(() => { logger.warn("[agent] failed to close writer") })
    }
  }
}

// ─── Helper Functions ──────────────────────────────────────────────────

const MAX_PREVIEW_CHARS = 200
const MAX_SUMMARY_JSON_CHARS = 12000

function previewOf(value: unknown, max = MAX_PREVIEW_CHARS): string | undefined {
  if (value === undefined || value === null) return undefined
  const text = String(value).replace(/\s+/g, " ").trim()
  if (!text) return undefined
  return text.length > max ? text.slice(0, max) + "…" : text
}

function joinPreviews(...parts: Array<string | undefined>): string | undefined {
  const nonEmpty = parts.filter((p): p is string => !!p)
  if (nonEmpty.length === 0) return undefined
  return nonEmpty.join(" — ")
}

function buildBlockPreview(b: any): string | undefined {
  const data = b.data || {}
  switch (b.type) {
    case "cover":
      return joinPreviews(previewOf(data.author), previewOf(data.subject), previewOf(data.college))
    case "section":
      return previewOf(data.content, 240)
    case "code":
      return joinPreviews(previewOf(data.language ? `(${data.language})` : undefined), previewOf(data.code, 240))
    case "problem":
      return joinPreviews(previewOf(data.question, 200), previewOf(data.solution, 160))
    case "table": {
      const headerPreview = Array.isArray(data.headers) && data.headers.length > 0
        ? "headers: " + data.headers.join(", ")
        : undefined
      return joinPreviews(previewOf(data.caption), previewOf(headerPreview, 200))
    }
    case "appendix":
      return previewOf(data.content, 240)
    case "math":
      return previewOf(data.equation, 240)
    case "barchart": {
      const labelsPreview = Array.isArray(data.labels) && data.labels.length > 0
        ? "labels: " + data.labels.join(", ")
        : undefined
      return previewOf(labelsPreview, 200)
    }
    case "callout":
      return previewOf(data.content, 200)
    case "blockquote":
      return joinPreviews(previewOf(data.quote, 200), previewOf(data.citation))
    case "definition":
      return previewOf(data.definition, 200)
    case "contact":
      return joinPreviews(previewOf(data.name), previewOf(data.title), previewOf(data.email))
    case "experience":
      return joinPreviews(previewOf(data.company), previewOf(data.role), previewOf(data.startDate), previewOf(data.endDate))
    case "education":
      return joinPreviews(previewOf(data.school), previewOf(data.degree), previewOf(data.startDate), previewOf(data.endDate))
    case "project":
      return joinPreviews(previewOf(data.role), previewOf(data.description, 200))
    case "shape":
      return previewOf(data.shapeType)
    case "list":
      return Array.isArray(data.items) ? previewOf(data.items.join(", "), 200) : undefined
    case "footnote":
      return previewOf(data.content, 200)
    case "ref":
      return previewOf(data.target)
    case "bibliography":
      return Array.isArray(data.entries) && data.entries.length > 0 ? `${data.entries.length} entries` : undefined
    default:
      return undefined
  }
}

function formatBlockSummary(blocks: any[]): any[] {
  if (!blocks?.length) return []
  const summaries = blocks.map((b: any) => {
    if (!b || typeof b !== "object") return b
    let label: string | undefined
    const data = b.data || {}
    if (b.type === "section") label = data.heading
    else if (b.type === "code") label = data.language ? `${data.language} block` : undefined
    else if (b.type === "problem") label = data.number ? `Question ${data.number}` : (data.question ? String(data.question).slice(0, 35) : undefined)
    else if (b.type === "cover") label = data.title
    else if (b.type === "table") label = data.caption || "Table"
    else if (b.type === "barchart") label = data.title || "Chart"
    else if (b.type === "callout") label = data.variant ? `${data.variant} callout` : undefined
    else if (b.type === "definition") label = data.term
    else if (b.type === "appendix") label = data.title
    else if (b.type === "toc") label = data.title || "Table of Contents"
    else if (b.name) label = b.name

    const cleanLabel = label ? (label.length > 40 ? label.slice(0, 40) + "…" : label) : undefined
    const summary: Record<string, unknown> = {
      id: b.id,
      type: b.type,
      ...(cleanLabel ? { title: cleanLabel } : {}),
      ...(b.disabled ? { disabled: true } : {}),
    }

    // Include image description/ocrText so the agent knows what images contain
    if (b.type === "image") {
      if (data.description) summary.imageDescription = String(data.description).slice(0, 500)
      if (data.ocrText) summary.imageOcrText = String(data.ocrText).slice(0, 2000)
    } else {
      // Content preview so the agent can see what each block holds without a read call
      const preview = buildBlockPreview(b)
      if (preview) summary.preview = preview
    }

    return summary
  })

  // Global size guard — shrink previews if the full summary would flood the system prompt
  if (JSON.stringify(summaries).length > MAX_SUMMARY_JSON_CHARS) {
    for (const s of summaries) {
      if (s && typeof s === "object") {
        const preview = (s as Record<string, unknown>).preview
        if (typeof preview === "string" && preview.length > 80) {
          (s as Record<string, unknown>).preview = preview.slice(0, 80) + "…"
        }
      }
    }
  }

  return summaries
}

function summarizeTypeCounts(blocks: any[]): string {
  const counts: Record<string, number> = {}
  for (const b of blocks ?? []) {
    const type = (b as Record<string, unknown>).type as string
    counts[type] = (counts[type] || 0) + 1
  }
  return Object.entries(counts).map(([t, c]) => c + " " + t + (c > 1 ? "s" : "")).join(", ")
}

function buildAssistantMessage(toolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }>, reasoningText = ""): any {
  if (toolCalls.length === 0) return null

  const parts: any[] = []
  if (reasoningText) {
    parts.push({ type: "reasoning", text: reasoningText })
  }
  for (const tc of toolCalls) {
    parts.push({
      type: "tool-call",
      toolCallId: tc.id,
      toolName: tc.name,
      input: tc.args,
    })
  }

  return { role: "assistant", content: parts }
}

export function buildToolResultMessages(
  toolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }>,
  toolResults: Map<string, ToolResult>,
): any[] {
  const messages: any[] = []

  for (const tc of toolCalls) {
    const result = toolResults.get(tc.id)

    let outputValue: Record<string, unknown>
    if (result?.success === false) {
      outputValue = { status: "error", error: result.error }
    } else {
      outputValue = result?.state ?? { status: "completed" }
    }

    messages.push({
      role: "tool",
      content: [{
        type: "tool-result",
        toolCallId: tc.id,
        toolName: tc.name,
        output: { type: "json", value: outputValue },
      }],
    })
  }

  return messages
}

async function generateAiSessionSummary(
  messages: any[],
): Promise<string> {
  // Use structured parsing of tool calls instead of an LLM call — more reliable and free
  const actions: string[] = []
  const seenActions = new Set<string>()

  function addAction(action: string) {
    if (seenActions.has(action)) return
    seenActions.add(action)
    actions.push(action)
  }

  for (const msg of messages) {
    if (!msg || msg.role !== "assistant" || !Array.isArray(msg.content)) continue
    for (const part of msg.content) {
      if (!part || typeof part !== "object" || part.type !== "tool-call") continue
      const toolName = part.toolName || ""
      const args = (part.input || part.args || {}) as Record<string, any>

      if (toolName === "addBlock" || toolName === "insertBlock") {
        const bt = args.type
        if (bt === "code") addAction("Added code block")
        else if (bt === "cover") addAction("Created cover page")
        else if (bt === "table") addAction("Inserted table")
        else if (bt === "math") addAction("Added math equation")
        else if (bt === "section") addAction("Added section")
        else if (bt) addAction(`Added ${bt} block`)
      } else if (toolName === "updateBlock" || toolName === "patchBlockContent") {
        addAction("Edited content")
      } else if (toolName === "setBlocks") {
        addAction("Filled document")
      } else if (toolName === "reorderBlocks") {
        addAction("Reordered sections")
      } else if (toolName === "removeBlock") {
        addAction("Removed block")
      } else if (toolName === "setTitle") {
        addAction("Set title")
      } else if (toolName === "setPdfOption") {
        addAction("Configured layout")
      } else if (toolName === "selectTemplate") {
        addAction("Applied template")
      }
    }
  }

  if (actions.length > 0) {
    if (actions.length === 1) return actions[0]
    if (actions.length === 2) return `${actions[0]} & ${actions[1].toLowerCase()}`
    return `${actions[0]}, ${actions[1].toLowerCase()} & ${actions.length - 2} more`
  }

  return "Document edited"
}

// ─── Mistake Memory ────────────────────────────────────────────────────

function addLesson(session: Session, lesson: string): void {
  const trimmed = lesson.trim().slice(0, 300)
  if (!trimmed) return
  const existing = session.lessons ?? []
  const deduped = existing.filter(l => l.toLowerCase() !== trimmed.toLowerCase())
  deduped.unshift(trimmed)
  session.lessons = deduped.slice(0, MAX_LESSONS)
}

function deriveLesson(toolName: string, error: string | undefined): string {
  const err = (error ?? "").toLowerCase()
  if (err.includes("not found") && (toolName === "updateBlock" || toolName === "removeBlock" || toolName === "patchBlockContent" || toolName === "insertBlock")) {
    return `${toolName} failed: block IDs come from readBlocks() output — never guess or invent them.`
  }
  if (toolName === "patchBlockContent" && err.includes("targettext")) {
    return "patchBlockContent: copy targetText verbatim from readBlock()/readBlocks() output — exact text, no paraphrasing."
  }
  if (toolName === "reorderBlocks") {
    return "reorderBlocks: include EVERY block ID, in the desired order, taken from readBlocks() — no omissions, no extras."
  }
  if (toolName === "setBlocks") {
    return "setBlocks is only for brand-new documents. On existing documents use addBlock/insertBlock/updateBlock."
  }
  if (toolName === "addBlock" || toolName === "insertBlock" || toolName === "updateBlock" || toolName === "setBlocks") {
    if (err.includes("latex") || err.includes("\\frac") || err.includes("typst")) {
      return "Math blocks must use Typst syntax (frac(a,b), sum_(i=1)^n) — never LaTeX (\\frac{a}{b})."
    }
    if (err.includes("unknown language") || err.includes("valid options")) {
      return "code blocks: language must be one of python, js, ts, java, cpp, c, go, rust, bash, sql, html, css."
    }
    if (err.includes("same number of columns")) {
      return "table blocks: every row must have the same number of cells as the headers."
    }
  }
  return `${toolName} failed: ${(error ?? "").slice(0, 200)}. Understand the error and retry with a corrected approach.`
}
