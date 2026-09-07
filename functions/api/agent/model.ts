import type { Provider, Env, StreamChunk } from "./types"
import { DEFAULT_MODELS, OPENAI_MODELS_LIST, GEMINI_MODELS_LIST, DEEPSEEK_MODELS_LIST, DEEPSEEK_BASE_URL, PREMIUM_AGENT_MODEL, PREMIUM_AGENT_MODELS } from "./types"
import { stripImagesFromText } from "./messages"
import { isSupportedAttachmentContentType } from "./media"
import type { Logger } from "../utils/logger"
import type { ChatCompletionChunk } from "openai/resources/chat/completions/completions"

interface StreamResponseResult {
  textContent: string
  reasoningText: string
  toolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }>
  usage: { promptTokens: number; completionTokens: number; totalTokens: number }
  finishReason: string
}

export type AgentModelErrorCode =
  | "AGENT_ABORTED"
  | "MODEL_TIMEOUT"
  | "MODEL_RATE_LIMITED"
  | "MODEL_UNAVAILABLE"
  | "MODEL_EMPTY_RESPONSE"
  | "MODEL_MALFORMED_TOOL_CALL"
  | "MODEL_UNSUPPORTED_FINISH_REASON"
  | "MODEL_ATTACHMENT_UNAVAILABLE"
  | "MODEL_MEDIA_UNSUPPORTED"

/** Stable provider failures that the API can safely expose to clients. */
export class AgentModelError extends Error {
  readonly code: AgentModelErrorCode
  readonly retryable: boolean
  readonly status?: number

  constructor(code: AgentModelErrorCode, message: string = code, options?: { retryable?: boolean; status?: number; cause?: unknown }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause })
    this.name = "AgentModelError"
    this.code = code
    this.retryable = options?.retryable ?? (
      code === "AGENT_ABORTED"
      || code === "MODEL_TIMEOUT"
      || code === "MODEL_RATE_LIMITED"
      || code === "MODEL_UNAVAILABLE"
    )
    this.status = options?.status
  }
}

export function createAgentAbortError(): AgentModelError {
  return new AgentModelError("AGENT_ABORTED", "AGENT_ABORTED")
}

/** Collapse SDK/provider-specific errors into a stable public outcome. */
export function normalizeAgentModelError(error: unknown): AgentModelError {
  if (error instanceof AgentModelError) return error
  const candidate = error as { status?: unknown; name?: unknown; message?: unknown } | null
  const message = typeof candidate?.message === "string" ? candidate.message : String(error ?? "")
  const status = typeof candidate?.status === "number" ? candidate.status : undefined
  if (isAbortLike(error)) return createAgentAbortError()
  if (candidate?.name === "TimeoutError" || candidate?.name === "APIConnectionTimeoutError" || /timed? ?out|timeout/i.test(message)) {
    return new AgentModelError("MODEL_TIMEOUT", "The AI model took too long to respond.", { retryable: true, status })
  }
  if (status === 429 || /429|rate limit|quota|too many requests/i.test(message)) {
    return new AgentModelError("MODEL_RATE_LIMITED", "The AI model is temporarily rate limited.", { retryable: true, status })
  }
  if (status === 408 || status === 409 || (status !== undefined && status >= 500) || /unavailable|overloaded|connection|network/i.test(message)) {
    return new AgentModelError("MODEL_UNAVAILABLE", "The AI model is temporarily unavailable.", { retryable: true, status })
  }
  return new AgentModelError("MODEL_UNAVAILABLE", "The AI model could not complete this turn.", { retryable: false, status, cause: error })
}

function isAbortLike(error: unknown): boolean {
  if (!error || typeof error !== "object") return false
  const candidate = error as { name?: unknown; code?: unknown; message?: unknown }
  return candidate.name === "AbortError" || candidate.code === "ABORT_ERR" || candidate.message === "AGENT_ABORTED"
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw createAgentAbortError()
}

/** Backwards-compatible provider selector for callers still on the v1 API. */
export function selectProvider(
  modelPreference: string,
  options: { hasOpenAI: boolean; hasGemini: boolean; hasDeepSeek: boolean; userPlan?: string },
): { provider: Provider; modelName?: string } {
  const { hasOpenAI, hasGemini, userPlan } = options
  if (modelPreference === "auto") {
    if (userPlan === "premium") return { provider: "openai", modelName: PREMIUM_AGENT_MODEL }
    if (hasOpenAI) return { provider: "openai" }
    if (hasGemini) return { provider: "gemini" }
    return { provider: "openai" }
  }
  if (OPENAI_MODELS_LIST.includes(modelPreference)) return { provider: "openai", modelName: modelPreference }
  if (GEMINI_MODELS_LIST.includes(modelPreference)) return { provider: "gemini", modelName: modelPreference }
  if (DEEPSEEK_MODELS_LIST.includes(modelPreference)) return { provider: "deepseek", modelName: modelPreference }
  return { provider: "openai" }
}

interface StreamResponseParams {
  provider: Provider
  modelName: string
  systemPrompt: string
  messages: any[]
  tools: any[]
  apiKey: string
  signal?: AbortSignal
  logger: Logger
  onChunk: (chunk: StreamChunk) => Promise<void>
  reasoningEffort?: string
  forceToolChoice?: boolean
}

const REASONING_MODELS_OPENAI = new Set([
  "o3", "o3-mini", "o4-mini", "gpt-5.6-luna",
])

const REASONING_MODELS_GEMINI = new Set([
  "gemini-3.6-flash",
])

const REASONING_MODELS_DEEPSEEK = new Set([
  "deepseek-v4-flash",
])

// A provider request that produces no data (silence) for this long is treated
// as a transient failure: rotate keys / fall back instead of hanging the turn.
const STREAM_SILENCE_TIMEOUT_MS = 90_000
// Auxiliary verification calls get a shorter hard cap.
const AUX_CALL_TIMEOUT_MS = 45_000

// Error surfaced when a per-call silence deadline fires while the overall
// turn is still healthy. `status: 524` reuses the Cloudflare-edge transient
// classification so run-agent rotates keys / falls back to Gemini.
export function createTimeoutError(): Error & { status: number; name: string } {
  const err = new Error("MODEL_TIMEOUT") as Error & { status: number; name: string }
  err.name = "MODEL_TIMEOUT"
  err.status = 524
  return err
}

// Combined abort signal with a resettable silence deadline: aborts when the
// parent signal aborts OR when nothing calls `reset()` for `silenceMs`.
// `cleanup()` must run when the request finishes so the timer never outlives
// the call (Workers isolates stay alive while timers are pending).
function createCallSignal(
  parent: AbortSignal | undefined,
  silenceMs: number,
): { signal: AbortSignal; reset: () => void; cleanup: () => void } {
  if (parent?.aborted) {
    return { signal: parent, reset: () => {}, cleanup: () => {} }
  }
  const controller = new AbortController()
  const onAbort = () => controller.abort()
  parent?.addEventListener("abort", onAbort, { once: true })
  let timer: ReturnType<typeof setTimeout>
  const arm = () => {
    clearTimeout(timer)
    timer = setTimeout(onAbort, silenceMs)
  }
  arm()
  return {
    signal: controller.signal,
    reset: arm,
    cleanup: () => {
      clearTimeout(timer)
      parent?.removeEventListener("abort", onAbort)
    },
  }
}

// Race a promise against the auxiliary-call timeout and the parent abort for
// SDKs that cannot take an AbortSignal (e.g. @google/genai).
function withAuxTimeout<T>(promise: Promise<T>, parent?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (parent?.aborted) {
      reject(createAgentAbortError())
      return
    }
    const onAbort = () => reject(createAgentAbortError())
    parent?.addEventListener("abort", onAbort, { once: true })
    const timer = setTimeout(() => reject(createTimeoutError()), AUX_CALL_TIMEOUT_MS)
    promise.then(
      (value) => {
        clearTimeout(timer)
        parent?.removeEventListener("abort", onAbort)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        parent?.removeEventListener("abort", onAbort)
        reject(err)
      },
    )
  })
}

/** Race SDK calls that do not accept an AbortSignal (notably Gemini) against
 * the turn signal so cancellation and the hard deadline do not wait for the
 * provider promise to settle. The underlying SDK request may finish in the
 * background, but no result can reach the turn after this promise rejects. */
function withParentAbort<T>(promise: Promise<T>, parent?: AbortSignal): Promise<T> {
  if (!parent) return promise
  return new Promise<T>((resolve, reject) => {
    if (parent.aborted) {
      reject(createAgentAbortError())
      return
    }
    let settled = false
    const onAbort = () => {
      if (settled) return
      settled = true
      reject(createAgentAbortError())
    }
    parent.addEventListener("abort", onAbort, { once: true })
    promise.then(
      (value) => {
        if (settled) return
        settled = true
        parent.removeEventListener("abort", onAbort)
        resolve(value)
      },
      (error) => {
        if (settled) return
        settled = true
        parent.removeEventListener("abort", onAbort)
        reject(error)
      },
    )
  })
}

function supportsReasoning(modelName: string, provider: Provider): boolean {
  if (provider === "openai") return REASONING_MODELS_OPENAI.has(modelName)
  if (provider === "deepseek") return REASONING_MODELS_DEEPSEEK.has(modelName)
  return REASONING_MODELS_GEMINI.has(modelName)
}

interface DeepSeekEffortConfig {
  thinking: "enabled" | "disabled"
  effort?: "low" | "high" | "max"
}

function mapReasoningEffort(effort: string | undefined): {
  openaiEffort?: string | null
  geminiThinking: boolean
  deepseek?: DeepSeekEffortConfig
} {
  if (!effort || effort === "none") {
    return { openaiEffort: null, geminiThinking: false, deepseek: { thinking: "disabled" } }
  }
  if (effort === "low") {
    return { openaiEffort: "low", geminiThinking: true, deepseek: { thinking: "enabled", effort: "low" } }
  }
  if (effort === "medium") {
    return { openaiEffort: "medium", geminiThinking: true, deepseek: { thinking: "enabled", effort: "high" } }
  }
  if (effort === "high" || effort === "xhigh") {
    return { openaiEffort: "high", geminiThinking: true, deepseek: { thinking: "enabled", effort: "high" } }
  }
  if (effort === "max") {
    return { openaiEffort: "high", geminiThinking: true, deepseek: { thinking: "enabled", effort: "max" } }
  }
  // Unknown/unspecified effort — default to DeepSeek's default (high) kept
  // lower for cost: thinking enabled at low effort.
  return { openaiEffort: "medium", geminiThinking: true, deepseek: { thinking: "enabled", effort: "low" } }
}

export function getApiKeys(env: Env, provider: Provider): string[] {
  if (provider === "openai") {
    const keys = typeof env.OPENAI_API_KEYS === "string"
      ? env.OPENAI_API_KEYS.split(",").map(k => k.trim()).filter(Boolean)
      : env.OPENAI_API_KEY ? [env.OPENAI_API_KEY] : []
    return keys
  }

  if (provider === "deepseek") {
    const keys = typeof env.DEEPSEEK_API_KEYS === "string"
      ? env.DEEPSEEK_API_KEYS.split(",").map(k => k.trim()).filter(Boolean)
      : env.DEEPSEEK_API_KEY ? [env.DEEPSEEK_API_KEY] : []
    return keys
  }

  const keys = typeof env.GEMINI_API_KEYS === "string"
    ? env.GEMINI_API_KEYS.split(",").map(k => k.trim()).filter(Boolean)
    : env.GEMINI_API_KEY ? [env.GEMINI_API_KEY] : []
  return keys
}

export type AgentModelResolution =
  | { ok: true; provider: "openai" | "gemini"; modelName: string; apiKeys: string[] }
  | { ok: false; error: "MODEL_UNAVAILABLE" | "PREMIUM_REQUIRED" }

/** Candidate routes in preference order. Free auto mode can fail over from
 * OpenAI to Gemini; premium auto remains pinned to Luna as advertised. */
export function resolveAgentModelCandidates(
  modelPreference: string,
  userPlan: string,
  env: Env,
): Array<Extract<AgentModelResolution, { ok: true }>> {
  const primary = resolveAgentModel(modelPreference, userPlan, env)
  if (!primary.ok) return []
  if (userPlan !== "free" || modelPreference !== "auto") return [primary]
  const candidates: Array<Extract<AgentModelResolution, { ok: true }>> = [primary]
  const fallbackKeys = getApiKeys(env, "gemini")
  if (primary.provider !== "gemini" && fallbackKeys.length > 0) {
    candidates.push({ ok: true, provider: "gemini", modelName: getDefaultModel("gemini", false, env), apiKeys: fallbackKeys })
  }
  return candidates
}

/**
 * The single agent-routing policy. The client currently always requests
 * `auto`, but keeping the preference parameter here makes invalid or legacy
 * callers deterministic instead of letting validation and execution drift.
 */
export function resolveAgentModel(
  modelPreference: string,
  userPlan: string,
  env: Env,
): AgentModelResolution {
  const openaiKeys = getApiKeys(env, "openai")
  const geminiKeys = getApiKeys(env, "gemini")

  if (userPlan === "premium") {
    const selectedModel = modelPreference === "auto" ? PREMIUM_AGENT_MODEL : modelPreference
    if (!PREMIUM_AGENT_MODELS.includes(selectedModel as typeof PREMIUM_AGENT_MODELS[number])) {
      return { ok: false, error: "MODEL_UNAVAILABLE" }
    }
    return openaiKeys.length > 0
      ? { ok: true, provider: "openai", modelName: selectedModel, apiKeys: openaiKeys }
      : { ok: false, error: "MODEL_UNAVAILABLE" }
  }

  if (modelPreference !== "auto") {
    // Model selection is not exposed for free accounts. Reject the premium
    // identifier distinctly so callers can present the existing upgrade UI.
    return modelPreference === PREMIUM_AGENT_MODEL
      ? { ok: false, error: "PREMIUM_REQUIRED" }
      : { ok: false, error: "MODEL_UNAVAILABLE" }
  }

  if (openaiKeys.length > 0) {
    return { ok: true, provider: "openai", modelName: getDefaultModel("openai", false, env), apiKeys: openaiKeys }
  }
  if (geminiKeys.length > 0) {
    return { ok: true, provider: "gemini", modelName: getDefaultModel("gemini", false, env), apiKeys: geminiKeys }
  }
  return { ok: false, error: "MODEL_UNAVAILABLE" }
}

export function getDefaultModel(provider: Provider, cheap: boolean, env?: Env): string {
  if (provider === "openai") {
    if (cheap) return env?.OPENAI_MODEL_CHEAP || DEFAULT_MODELS.openaiCheap
    return env?.OPENAI_MODEL_DEFAULT || DEFAULT_MODELS.openaiDefault
  }
  if (provider === "deepseek") {
    return env?.DEEPSEEK_MODEL_DEFAULT || DEFAULT_MODELS.deepseekDefault
  }
  return env?.GEMINI_MODEL_DEFAULT || DEFAULT_MODELS.geminiDefault
}

export function convertToOpenAIMessages(systemPrompt: string, messages: any[], preserveReasoning = false): any[] {
  const result: any[] = [{ role: "system", content: systemPrompt }]
  for (const msg of messages) {
    if (!msg || typeof msg !== "object") continue

    if (msg.role === "user") {
      if (typeof msg.content === "string") {
        result.push({ role: "user", content: msg.content })
      } else if (Array.isArray(msg.content)) {
        const content: any[] = []
        for (const part of msg.content) {
          if (!part || typeof part !== "object") continue
          if (part.type === "text" && typeof part.text === "string") {
            content.push({ type: "text", text: stripImagesFromText(part.text) })
          } else if ((part.type === "image_data" || part.type === "image_url") && (typeof part.data === "string" || typeof part.url === "string")) {
            const rawUrl = typeof part.data === "string" ? part.data : (part.url as string)
            content.push({ type: "image_url", image_url: { url: rawUrl } })
          } else if (part.type === "image_ref" && typeof part.url === "string") {
            content.push({ type: "image_url", image_url: { url: part.url } })
          } else if ((part.type === "file_data" || part.type === "file_url") && (typeof part.data === "string" || typeof part.url === "string")) {
            const fileData = typeof part.data === "string" ? part.data : part.url
            content.push({ type: "file", file: { filename: part.filename || "attachment.pdf", file_data: fileData } })
          }
        }
        result.push({ role: "user", content: content.length > 0 ? content : [{ type: "text", text: "" }] })
      }
    } else if (msg.role === "assistant") {
      if (typeof msg.content === "string") {
        result.push({ role: "assistant", content: msg.content })
      } else if (Array.isArray(msg.content)) {
        const textParts: string[] = []
        const reasoningParts: string[] = []
        const toolCalls: any[] = []
        for (const part of msg.content) {
          if (!part || typeof part !== "object") continue
          if (part.type === "text") textParts.push(part.text)
          if (part.type === "reasoning" && typeof part.text === "string") reasoningParts.push(part.text)
          if (part.type === "tool-call") {
            toolCalls.push({
              id: part.toolCallId || part.id || `call_${crypto.randomUUID().slice(0, 8)}`,
              type: "function",
              function: {
                name: part.toolName || part.name || "unknown",
                arguments: JSON.stringify(part.input ?? part.args ?? {}),
              },
            })
          }
        }
        const entry: any = { role: "assistant" }
        if (textParts.length > 0) entry.content = textParts.join("")
        if (toolCalls.length > 0) {
          entry.content = entry.content || null
          entry.tool_calls = toolCalls
        }
        // DeepSeek requires the chain-of-thought to be passed back verbatim in
        // every subsequent request (400 otherwise). Other providers ignore it.
        if (preserveReasoning && reasoningParts.length > 0) {
          entry.reasoning_content = reasoningParts.join("")
        }
        if (entry.content === undefined && toolCalls.length === 0) {
          entry.content = ""
        }
        result.push(entry)
      }
    } else if (msg.role === "tool") {
      const parts = Array.isArray(msg.content) ? msg.content : []
      for (const part of parts) {
        if (!part || typeof part !== "object") continue
        if (part.type === "tool-result") {
          const output = part.output?.value ?? part.result ?? "{}"
          const outputStr = typeof output === "string" ? output : JSON.stringify(output)
          result.push({
            role: "tool",
            tool_call_id: part.toolCallId || part.id || "",
            content: outputStr,
          })
        }
      }
    }
  }
  return result
}

export function convertToResponsesInput(messages: any[]): any[] {
  const result: any[] = []
  for (const msg of messages) {
    if (!msg || typeof msg !== "object") continue

    if (msg.role === "user") {
      if (typeof msg.content === "string") {
        result.push({ role: "user", content: msg.content })
      } else if (Array.isArray(msg.content)) {
        const content: any[] = []
        for (const part of msg.content) {
          if (!part || typeof part !== "object") continue
          if (part.type === "text" && typeof part.text === "string") {
            content.push({ type: "input_text", text: stripImagesFromText(part.text) })
          } else if ((part.type === "image_data" || part.type === "image_url") && (typeof part.data === "string" || typeof part.url === "string")) {
            const rawUrl = typeof part.data === "string" ? part.data : (part.url as string)
            content.push({ type: "input_image", image_url: rawUrl, detail: "auto" })
          } else if (part.type === "image_ref" && typeof part.url === "string") {
            content.push({ type: "input_image", image_url: part.url, detail: "auto" })
          } else if ((part.type === "file_data" || part.type === "file_url") && (typeof part.data === "string" || typeof part.url === "string")) {
            const fileData = typeof part.data === "string" ? part.data : part.url
            content.push({ type: "input_file", filename: part.filename || "attachment.pdf", file_data: fileData })
          }
        }
        result.push({ role: "user", content: content.length > 0 ? content : "" })
      }
    } else if (msg.role === "assistant") {
      if (typeof msg.content === "string") {
        result.push({ role: "assistant", content: msg.content })
      } else if (Array.isArray(msg.content)) {
        const textParts: string[] = []
        const toolCalls: any[] = []
        for (const part of msg.content) {
          if (!part || typeof part !== "object") continue
          if (part.type === "text" && typeof part.text === "string") textParts.push(part.text)
          if (part.type === "tool-call") {
            toolCalls.push({
              type: "function_call",
              call_id: part.toolCallId || part.id || `call_${crypto.randomUUID().slice(0, 8)}`,
              name: part.toolName || part.name || "unknown",
              arguments: JSON.stringify(part.input ?? part.args ?? {}),
            })
          }
        }
        if (textParts.length > 0) {
          result.push({ role: "assistant", content: textParts.join("") })
        } else if (toolCalls.length === 0) {
          result.push({ role: "assistant", content: "" })
        }
        for (const tc of toolCalls) {
          result.push(tc)
        }
      }
    } else if (msg.role === "tool") {
      const parts = Array.isArray(msg.content) ? msg.content : []
      for (const part of parts) {
        if (!part || typeof part !== "object") continue
        if (part.type === "tool-result") {
          const output = part.output?.value ?? part.result ?? "{}"
          const outputStr = typeof output === "string" ? output : JSON.stringify(output)
          result.push({
            type: "function_call_output",
            call_id: part.toolCallId || part.id || "",
            output: outputStr,
          })
        }
      }
    }
  }
  return result
}

export function convertToGeminiMessages(systemPrompt: string, messages: any[]): {
  contents: any[]
  systemInstruction?: any
} {
  const contents: any[] = []

  for (const msg of messages) {
    if (!msg || typeof msg !== "object") continue

    if (msg.role === "user") {
      if (typeof msg.content === "string") {
        contents.push({ role: "user", parts: [{ text: msg.content }] })
      } else {
        const parts: any[] = []
        for (const part of msg.content ?? []) {
          if (!part || typeof part !== "object") continue
          if (part.type === "text" && typeof part.text === "string") parts.push({ text: stripImagesFromText(part.text) })
          if ((part.type === "image_data" || part.type === "image_url" || part.type === "file_data") && (typeof part.data === "string" || typeof part.url === "string")) {
            const raw = typeof part.data === "string" ? part.data : (part.url as string)
            const match = raw.match(/^data:([^;]+);base64,(.+)$/s)
            if (match) parts.push({ inlineData: { mimeType: part.contentType || match[1], data: match[2] } })
            else if (raw.startsWith("http://") || raw.startsWith("https://")) parts.push({ text: `[Attached image: ${part.filename || "image"}]` })
          } else if (part.type === "image_ref" && typeof part.url === "string") {
            parts.push({ text: `[Attached image: ${part.filename || "image"}]` })
          }
        }
        contents.push({ role: "user", parts: parts.length > 0 ? parts : [{ text: "" }] })
      }
    } else if (msg.role === "assistant") {
      if (typeof msg.content === "string") {
        contents.push({ role: "model", parts: [{ text: msg.content }] })
      } else if (Array.isArray(msg.content)) {
        const parts: any[] = []
        for (const part of msg.content) {
          if (!part || typeof part !== "object") continue
          if (part.type === "text" && part.text) {
            parts.push({ text: part.text })
          }
          if (part.type === "tool-call") {
            parts.push({
              functionCall: {
                name: part.toolName || part.name || "unknown",
                args: part.input ?? part.args ?? {},
              },
            })
          }
        }
        if (parts.length > 0) {
          contents.push({ role: "model", parts })
        }
      }
    } else if (msg.role === "tool") {
      const parts = Array.isArray(msg.content) ? msg.content : []
      const functionParts: any[] = []
      for (const part of parts) {
        if (!part || typeof part !== "object") continue
        if (part.type === "tool-result") {
          const output = part.output?.value ?? part.result ?? {}
          functionParts.push({
            functionResponse: {
              name: part.toolName || "unknown",
              response: typeof output === "object" && output !== null ? output : { result: output },
            },
          })
        }
      }
      if (functionParts.length > 0) {
        contents.push({
          role: "user",
          parts: functionParts,
        })
      }
    }
  }

  return {
    contents,
    systemInstruction: { role: "system", parts: [{ text: systemPrompt }] },
  }
}

export function convertToOpenAITools(toolDefs: any[]): any[] {
  return toolDefs.map(t => ({
    type: "function",
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }))
}

export function convertToResponsesTools(toolDefs: any[]): any[] {
  return toolDefs.map(t => ({
    type: "function",
    name: t.name,
    description: t.description,
    parameters: t.parameters,
  }))
}

export function convertToGeminiTools(toolDefs: any[]): any[] {
  return [{
    functionDeclarations: toolDefs.map(t => ({
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    })),
  }]
}

/**
 * Validate that all referenced files were owner-scoped and hydrated before a
 * provider request. Relative upload URLs are capability references for the
 * application, not media URLs a provider may fetch.
 */
export function validateProviderMedia(provider: Provider, messages: any[]): void {
  for (const message of messages) {
    if (!Array.isArray(message?.content)) continue
    for (const part of message.content) {
      if (!part || typeof part !== "object") continue
      const type = (part as { type?: unknown }).type
      if (type === "image_ref" || type === "file_ref") {
        throw new AgentModelError(
          "MODEL_ATTACHMENT_UNAVAILABLE",
          "An attachment could not be loaded for this agent turn.",
          { retryable: true },
        )
      }
      if (type !== "image_data" && type !== "file_data") continue
      const data = typeof part.data === "string" ? part.data : ""
      const contentType = typeof part.contentType === "string" ? part.contentType.split(";", 1)[0].toLowerCase() : ""
      if (!data.startsWith("data:") || !/^data:[^;]+;base64,[A-Za-z0-9+/=\s]+$/s.test(data)) {
        throw new AgentModelError("MODEL_ATTACHMENT_UNAVAILABLE", "An attachment could not be loaded for this agent turn.", { retryable: true })
      }
      if (!contentType) {
        throw new AgentModelError("MODEL_ATTACHMENT_UNAVAILABLE", "Attachment media type is missing.", { retryable: false })
      }
      if (!isSupportedAttachmentContentType(contentType)) {
        throw new AgentModelError("MODEL_MEDIA_UNSUPPORTED", "This attachment media type is not supported.", { retryable: false })
      }
      if (type === "image_data" && provider === "deepseek") {
        throw new AgentModelError("MODEL_MEDIA_UNSUPPORTED", "This model does not support image attachments.", { retryable: false })
      }
      if (type === "image_data" && !contentType.startsWith("image/")) {
        throw new AgentModelError("MODEL_MEDIA_UNSUPPORTED", "Image data has an unsupported media type.", { retryable: false })
      }
      if (type === "file_data" && contentType !== "application/pdf") {
        throw new AgentModelError("MODEL_MEDIA_UNSUPPORTED", "Only PDF attachments are supported by the agent.", { retryable: false })
      }
      if (type === "file_data" && provider === "gemini") {
        // Gemini's inlineData supports PDFs only on models with document
        // inputs. The configured flash route does; retain this check here so
        // adding a text-only model cannot silently drop the file.
        if (!modelNameSupportsPdf("gemini")) {
          throw new AgentModelError("MODEL_MEDIA_UNSUPPORTED", "This model does not support PDF attachments.", { retryable: false })
        }
      }
      if (contentType && !data.toLowerCase().startsWith("data:" + contentType + ";")) {
        throw new AgentModelError("MODEL_ATTACHMENT_UNAVAILABLE", "Attachment metadata does not match its data.", { retryable: false })
      }
    }
  }
}

function modelNameSupportsPdf(provider: Provider): boolean {
  return provider === "openai" || provider === "gemini"
}

function parseAccumulatedToolCalls(
  accumulatedToolCalls: Map<number, { id: string; name: string; args: string }>,
  logger: Logger,
): Array<{ id: string; name: string; args: Record<string, unknown> }> {
  const toolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }> = []
  for (const [, tc] of accumulatedToolCalls) {
    if (!tc.id || !tc.name || !tc.args.trim()) {
      throw new AgentModelError("MODEL_MALFORMED_TOOL_CALL", "The model returned an incomplete tool call.", { retryable: true })
    }
    try {
      const parsed = JSON.parse(tc.args)
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Tool arguments must be an object")
      toolCalls.push({ id: tc.id, name: tc.name, args: parsed })
    } catch (e) {
      logger.warn("[model] failed to parse tool call args", { error: e, toolName: tc.name })
      throw new AgentModelError("MODEL_MALFORMED_TOOL_CALL", "The model returned malformed tool arguments.", { retryable: true, cause: e })
    }
  }
  return toolCalls
}

async function streamOpenAIResponses(
  openai: any,
  params: StreamResponseParams,
): Promise<StreamResponseResult> {
  const { modelName, systemPrompt, messages, tools, signal, logger, onChunk, reasoningEffort } = params

  const responsesInput = convertToResponsesInput(messages)
  const responsesTools = tools.length > 0 ? convertToResponsesTools(tools) : undefined

  const { openaiEffort } = mapReasoningEffort(reasoningEffort)
  const reasoningSupported = supportsReasoning(modelName, "openai")

  const createParams: any = {
    model: modelName,
    instructions: systemPrompt,
    input: responsesInput,
    tools: responsesTools,
    stream: true,
  }
  if (reasoningSupported && openaiEffort) {
    createParams.reasoning = { effort: openaiEffort }
  }
  if (!reasoningSupported) {
    createParams.temperature = 0.2
  }
  if (responsesTools?.length && params.forceToolChoice) {
    createParams.tool_choice = "required"
  }

  const call = createCallSignal(signal, STREAM_SILENCE_TIMEOUT_MS)

  const accumulatedToolCalls = new Map<number, {
    id: string
    name: string
    args: string
  }>()

  let finishReason = "stop"
  let usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
  const textParts: string[] = []
  const reasoningTextParts: string[] = []

  try {
    throwIfAborted(signal)
    const stream = await openai.responses.create(createParams, { signal: call.signal })

    for await (const event of stream) {
      throwIfAborted(signal)
      call.reset()

      if (event.type === "response.output_text.delta" && event.delta) {
        textParts.push(event.delta)
        await onChunk({ type: "text", content: event.delta })
      } else if (event.type === "response.reasoning_text.delta" && event.delta) {
        reasoningTextParts.push(event.delta)
        await onChunk({ type: "reasoning", content: event.delta })
      } else if (event.type === "response.output_item.added") {
        if (event.item?.type === "function_call") {
          const idx = event.output_index ?? accumulatedToolCalls.size
          const existing = accumulatedToolCalls.get(idx) ?? {
            id: event.item.call_id || event.item.id || "",
            name: event.item.name || "",
            args: event.item.arguments || "",
          }
          if (event.item.call_id || event.item.id) existing.id = event.item.call_id || event.item.id
          if (event.item.name) existing.name = event.item.name
          if (event.item.arguments) existing.args = event.item.arguments
          accumulatedToolCalls.set(idx, existing)
        }
      } else if (event.type === "response.function_call_arguments.delta") {
        const idx = event.output_index ?? 0
        let existing = accumulatedToolCalls.get(idx)
        if (!existing) {
          existing = { id: event.item_id || "", name: "", args: "" }
          accumulatedToolCalls.set(idx, existing)
        }
        if (event.item_id && !existing.id) existing.id = event.item_id
        if (event.delta) existing.args += event.delta
      } else if (event.type === "response.function_call_arguments.done") {
        const idx = event.output_index ?? 0
        let existing = accumulatedToolCalls.get(idx)
        if (!existing) {
          existing = { id: event.item_id || "", name: event.name || "", args: event.arguments || "" }
          accumulatedToolCalls.set(idx, existing)
        } else {
          if (event.item_id && !existing.id) existing.id = event.item_id
          if (event.name) existing.name = event.name
          if (event.arguments) existing.args = event.arguments
        }
      } else if (event.type === "response.output_item.done") {
        if (event.item?.type === "function_call") {
          const idx = event.output_index ?? 0
          let existing = accumulatedToolCalls.get(idx)
          if (!existing) {
            existing = {
              id: event.item.call_id || event.item.id || "",
              name: event.item.name || "",
              args: event.item.arguments || "",
            }
            accumulatedToolCalls.set(idx, existing)
          } else {
            if (event.item.call_id || event.item.id) existing.id = event.item.call_id || event.item.id
            if (event.item.name) existing.name = event.item.name
            if (event.item.arguments) existing.args = event.item.arguments
          }
        }
      } else if (event.type === "response.completed") {
        if (event.response?.usage) {
          usage = {
            promptTokens: event.response.usage.input_tokens ?? 0,
            completionTokens: event.response.usage.output_tokens ?? 0,
            totalTokens: event.response.usage.total_tokens ?? 0,
          }
        }
        if (event.response?.status === "completed") {
          finishReason = accumulatedToolCalls.size > 0 ? "tool_calls" : "stop"
        } else if (event.response?.status === "incomplete") {
          if (event.response.incomplete_details?.reason === "max_output_tokens") {
            finishReason = "length"
          } else {
            finishReason = accumulatedToolCalls.size > 0 ? "tool_calls" : "stop"
          }
        }
        if (event.response?.error) {
          throw new Error(event.response.error.message || "Model response failed")
        }
      } else if (event.type === "error") {
        throw new Error((event as any).message || "Stream error received from model")
      }
    }
  } catch (err: any) {
    if (isAbortLike(err) || err?.name === "TimeoutError" || err?.name === "APIConnectionTimeoutError") {
      if (signal?.aborted) {
        logger.warn("OpenAI Responses stream aborted")
        throw createAgentAbortError()
      } else {
        logger.warn("OpenAI Responses stream silence timeout, treating as transient", { modelName })
        throw createTimeoutError()
      }
    } else {
      throw err
    }
  } finally {
    call.cleanup()
  }

  if (accumulatedToolCalls.size > 0 && finishReason === "stop") {
    finishReason = "tool_calls"
  }

  const toolCalls = parseAccumulatedToolCalls(accumulatedToolCalls, logger)

  const supportedFinishReasons = new Set(["stop", "tool_calls", "function_call", "length"])
  if (!supportedFinishReasons.has(finishReason)) {
    throw new AgentModelError("MODEL_UNSUPPORTED_FINISH_REASON", "The model ended with an unsupported outcome.", { retryable: false })
  }
  if (textParts.join("").trim().length === 0 && toolCalls.length === 0) {
    throw new AgentModelError("MODEL_EMPTY_RESPONSE", "The model returned no usable response.", { retryable: true })
  }

  return { textContent: textParts.join(""), reasoningText: reasoningTextParts.join(""), toolCalls, usage, finishReason }
}

async function streamOpenAICompletions(
  openai: any,
  params: StreamResponseParams,
): Promise<StreamResponseResult> {
  const { provider = "openai", modelName, systemPrompt, messages, tools, signal, logger, onChunk, reasoningEffort } = params

  const isDeepSeek = provider === "deepseek"
  const openaiMessages = convertToOpenAIMessages(systemPrompt, messages, isDeepSeek)
  const openaiTools = tools.length > 0 ? convertToOpenAITools(tools) : undefined

  const { openaiEffort, deepseek } = mapReasoningEffort(reasoningEffort)
  const reasoningSupported = supportsReasoning(modelName, provider)

  const createParams: any = {
    model: modelName,
    messages: openaiMessages,
    tools: openaiTools,
    stream: true,
    stream_options: { include_usage: true },
  }
  if (reasoningSupported && !isDeepSeek && openaiEffort) {
    if (modelName === "gpt-5.6-luna" && openaiTools?.length) {
      createParams.reasoning_effort = "none"
    } else {
      createParams.reasoning_effort = openaiEffort
    }
  }
  if (isDeepSeek && deepseek) {
    createParams.extra_body = { thinking: { type: deepseek.thinking } }
    if (deepseek.thinking === "enabled" && deepseek.effort) {
      createParams.reasoning_effort = deepseek.effort
    }
  }
  if (!reasoningSupported) {
    createParams.temperature = 0.2
    createParams.seed = 42
  }
  if (openaiTools?.length && params.forceToolChoice && provider !== "deepseek") {
    createParams.tool_choice = "required"
  }

  const call = createCallSignal(signal, STREAM_SILENCE_TIMEOUT_MS)

  const accumulatedToolCalls = new Map<number, {
    id: string
    name: string
    args: string
  }>()

  let finishReason = "stop"
  let usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
  const textParts: string[] = []
  const reasoningTextParts: string[] = []

  try {
    throwIfAborted(signal)
    const stream = await openai.chat.completions.create(createParams, { signal: call.signal }) as unknown as AsyncIterable<ChatCompletionChunk>

    for await (const chunk of stream) {
      throwIfAborted(signal)
      call.reset()

      const choice = chunk.choices?.[0]
      if (!choice) {
        if (chunk.usage) {
          usage = {
            promptTokens: chunk.usage.prompt_tokens ?? 0,
            completionTokens: chunk.usage.completion_tokens ?? 0,
            totalTokens: chunk.usage.total_tokens ?? 0,
          }
        }
        continue
      }

      if (choice.finish_reason) {
        finishReason = choice.finish_reason
      }

      const delta = choice.delta
      if (!delta) continue

      if (delta.content) {
        textParts.push(delta.content)
        await onChunk({ type: "text", content: delta.content })
      }

      const reasoningContent = (delta as Record<string, unknown>).reasoning_content as string | undefined
      if (reasoningContent) {
        reasoningTextParts.push(reasoningContent)
        await onChunk({ type: "reasoning", content: reasoningContent })
      }

      if (delta.tool_calls) {
        for (const tc of delta.tool_calls) {
          const idx = tc.index ?? 0
          let existing = accumulatedToolCalls.get(idx)

          if (!existing) {
            existing = { id: tc.id || "", name: tc.function?.name || "", args: "" }
            accumulatedToolCalls.set(idx, existing)
          }

          if (tc.id) existing.id = tc.id
          if (tc.function?.name) existing.name = tc.function.name
          if (tc.function?.arguments) {
            existing.args += tc.function.arguments
          }
        }
      }
    }
  } catch (err: any) {
    if (isAbortLike(err) || err?.name === "TimeoutError" || err?.name === "APIConnectionTimeoutError") {
      if (signal?.aborted) {
        logger.warn("OpenAI stream aborted")
        throw createAgentAbortError()
      } else {
        // The per-call silence deadline fired while the turn is healthy —
        // surface as a transient timeout so run-agent rotates/falls back.
        logger.warn("OpenAI stream silence timeout, treating as transient", { provider, modelName })
        throw createTimeoutError()
      }
    } else {
      throw err
    }
  } finally {
    call.cleanup()
  }

  const toolCalls = parseAccumulatedToolCalls(accumulatedToolCalls, logger)

  const supportedFinishReasons = new Set(["stop", "tool_calls", "function_call", "length"])
  if (!supportedFinishReasons.has(finishReason)) {
    throw new AgentModelError("MODEL_UNSUPPORTED_FINISH_REASON", "The model ended with an unsupported outcome.", { retryable: false })
  }
  if (textParts.join("").trim().length === 0 && toolCalls.length === 0) {
    throw new AgentModelError("MODEL_EMPTY_RESPONSE", "The model returned no usable response.", { retryable: true })
  }

  return { textContent: textParts.join(""), reasoningText: reasoningTextParts.join(""), toolCalls, usage, finishReason }
}

export async function streamOpenAI(
  params: StreamResponseParams,
): Promise<StreamResponseResult> {
  const { provider = "openai", apiKey } = params
  const isDeepSeek = provider === "deepseek"
  const { default: OpenAI } = await import("openai")
  const openai = new OpenAI({ apiKey, ...(isDeepSeek ? { baseURL: DEEPSEEK_BASE_URL } : {}) })

  if (!isDeepSeek && typeof (openai as any).responses?.create === "function") {
    return await streamOpenAIResponses(openai, params)
  }
  return await streamOpenAICompletions(openai, params)
}

export async function streamGemini(
  params: StreamResponseParams,
): Promise<StreamResponseResult> {
  const { modelName, systemPrompt, messages, tools, apiKey, signal, logger, onChunk, reasoningEffort } = params

  const { GoogleGenAI } = await import("@google/genai")
  const ai = new GoogleGenAI({ apiKey })
  throwIfAborted(signal)

  const { contents, systemInstruction } = convertToGeminiMessages(systemPrompt, messages)
  const geminiTools = tools.length > 0 ? convertToGeminiTools(tools) : undefined

  const { geminiThinking } = mapReasoningEffort(reasoningEffort)
  const reasoningSupported = supportsReasoning(modelName, "gemini")

  const response = await withParentAbort(ai.models.generateContentStream({
    model: modelName,
    contents,
    config: {
      systemInstruction,
      tools: geminiTools,
      temperature: 0.4,
      ...(reasoningSupported && geminiThinking ? { thinkingConfig: { includeThoughts: true } } : {}),
    },
  }), signal)
  throwIfAborted(signal)

  // The Google SDK cannot take an AbortSignal, so enforce the silence
  // deadline by racing the consumption loop against a resettable timer.
  const result = await new Promise<StreamResponseResult>((resolve, reject) => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const arm = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        // The abandoned SDK request keeps streaming after the deadline fires —
        // `settled` stops it from delivering stray chunks to the client once
        // run-agent has moved on to a fallback.
        settled = true
        reject(createTimeoutError())
      }, STREAM_SILENCE_TIMEOUT_MS)
    }
    arm()

    ;(async () => {
      let finishReason = "stop"
      let usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
      const toolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }> = []
      const seenToolCalls = new Set<string>()
      const textParts: string[] = []
      const reasoningTextParts: string[] = []

      try {
        for await (const chunk of response) {
          if (signal?.aborted) throw createAgentAbortError()
          if (settled) break
          arm()

          if (chunk.text && !settled) {
            textParts.push(chunk.text)
            await onChunk({ type: "text", content: chunk.text })
          }

          const parts = chunk.candidates?.[0]?.content?.parts
          if (parts) {
            for (const part of parts) {
              if (part.thought && part.text && !settled) {
                reasoningTextParts.push(part.text)
                await onChunk({ type: "reasoning", content: part.text })
              }
            }
          }

          const candidateFinishReason = chunk.candidates?.[0]?.finishReason
          if (typeof candidateFinishReason === "string") finishReason = candidateFinishReason.toLowerCase()

          if (chunk.functionCalls) {
            for (const fc of chunk.functionCalls) {
              const name = typeof fc.name === "string" ? fc.name : ""
              const args = fc.args
              if (!name || !args || typeof args !== "object" || Array.isArray(args)) {
                throw new AgentModelError("MODEL_MALFORMED_TOOL_CALL", "The model returned malformed tool arguments.", { retryable: true })
              }
              const key = (fc.id || name + ":" + JSON.stringify(args)) as string
              if (seenToolCalls.has(key)) continue
              seenToolCalls.add(key)
              toolCalls.push({
                id: fc.id || `fc_${crypto.randomUUID().slice(0, 8)}`,
                name,
                args: args as Record<string, unknown>,
              })
            }
          }

          if (chunk.usageMetadata) {
            usage = {
              promptTokens: chunk.usageMetadata.promptTokenCount ?? 0,
              completionTokens: chunk.usageMetadata.candidatesTokenCount ?? 0,
              totalTokens: chunk.usageMetadata.totalTokenCount ?? 0,
            }
          }
        }
        resolve({ textContent: textParts.join(""), reasoningText: reasoningTextParts.join(""), toolCalls, usage, finishReason })
      } catch (err: any) {
        if (isAbortLike(err) || err?.name === "AbortError") {
          logger.warn("Gemini stream aborted")
          if (signal?.aborted) reject(createAgentAbortError())
          else resolve({ textContent: textParts.join(""), reasoningText: reasoningTextParts.join(""), toolCalls, usage, finishReason })
        } else {
          reject(err)
        }
      } finally {
        clearTimeout(timer)
      }
    })()
  })

  const supportedFinishReasons = new Set(["stop", "tool_calls", "function_call", "length", ""])
  const normalizedFinishReason = result.finishReason.toLowerCase()
  if (!supportedFinishReasons.has(normalizedFinishReason)) {
    throw new AgentModelError("MODEL_UNSUPPORTED_FINISH_REASON", "The model ended with an unsupported outcome.", { retryable: false })
  }
  if (result.textContent.trim().length === 0 && result.toolCalls.length === 0) {
    throw new AgentModelError("MODEL_EMPTY_RESPONSE", "The model returned no usable response.", { retryable: true })
  }
  return result
}

export interface VerificationResult {
  ok: boolean
  issues: string[]
}

/**
 * Critic pass: verify the finished document against the user's request using
 * the provider's cheap model. Returns issues the agent must fix before
 * complete() is accepted. Fails open (ok:true) on unparseable output so the
 * critic can never brick a session.
 */
export async function verifyDocumentState(
  provider: Provider,
  env: Env,
  userRequest: string,
  changesSummary: string,
  contentSummary: string,
  apiKey: string,
  signal?: AbortSignal,
  onUsage?: (tokens: number) => void,
): Promise<VerificationResult> {
  const modelName = getDefaultModel(provider, true, env)

  const prompt = [
    "You are the final quality checker for a Plate-native document-editing assistant. Documents are Slate/Plate JSON compiled to a PDF.",
    "",
    "USER REQUEST:",
    userRequest.slice(0, 2000),
    "",
    "CHANGES MADE THIS TURN:",
    changesSummary.slice(0, 4000),
    "",
    "FINAL DOCUMENT (Plate node summaries):",
    contentSummary.slice(0, 8000),
    "",
    "Check whether the changes fully satisfy the user's request. Flag ONLY concrete, verifiable problems:",
    "- Requested items that are entirely missing (user asked for a table, chart, section, edit, etc. that does not exist in the final document)",
    "- The agent completed with NO changes at all when the request was a document task",
    "- Existing facts that were dropped or altered: numbers, dates, names, units, and code must be preserved exactly unless the user explicitly asked to change them",
    "- Explicit ordering instructions ignored (e.g., 'at the end', 'before X', 'after Y')",
    "- Math written as LaTeX (backslashes like \\frac, \\alpha) instead of Typst (frac(), alpha)",
    "- Content that contradicts or ignores the request",
    "- Duplicated content",
    "- Obviously wrong values (wrong numbers, names, or facts)",
    "Ignore cosmetic differences, wording choices, and anything not verifiable from the summaries.",
    "",
    "Reply with EXACTLY one line, either:",
    "VERIFY_OK",
    "or:",
    "VERIFY_FAIL: <issue 1>; <issue 2>; ...",
  ].join("\n")

  let text = ""
  try {
    if (provider === "openai" || provider === "deepseek") {
      const isDeepSeek = provider === "deepseek"
      const { default: OpenAI } = await import("openai")
      const openai = new OpenAI({ apiKey, ...(isDeepSeek ? { baseURL: DEEPSEEK_BASE_URL } : {}) })
      const call = createCallSignal(signal, AUX_CALL_TIMEOUT_MS)
      try {
        const completion = await openai.chat.completions.create({
          model: modelName,
          messages: [{ role: "system", content: prompt }],
          temperature: 0,
          ...(isDeepSeek
            ? { max_tokens: 500, extra_body: { thinking: { type: "disabled" } } }
            : { max_completion_tokens: 500 }),
        }, { signal: call.signal })
        text = completion.choices[0]?.message?.content || ""
        onUsage?.(completion.usage?.total_tokens ?? 0)
      } finally {
        call.cleanup()
      }
    } else {
      const { GoogleGenAI } = await import("@google/genai")
      const ai = new GoogleGenAI({ apiKey })
      const response = await withAuxTimeout(ai.models.generateContent({
        model: modelName,
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        config: { temperature: 0, maxOutputTokens: 500 },
      }), signal)
      text = response.text || ""
      onUsage?.(response.usageMetadata?.totalTokenCount ?? 0)
    }
  } catch (err: any) {
    if (err?.name === "AbortError" || err?.name === "MODEL_TIMEOUT" || err?.code === "AGENT_ABORTED" || err?.code === "MODEL_TIMEOUT") return { ok: true, issues: [] }
    throw err
  }

  const trimmed = text.trim()
  if (/^VERIFY_OK/i.test(trimmed)) return { ok: true, issues: [] }

  const failMatch = trimmed.match(/^VERIFY_FAIL:\s*(.+)/is)
  if (failMatch && failMatch[1]?.trim()) {
    const issues = failMatch[1].split(";").map(s => s.trim()).filter(Boolean).slice(0, 5)
    return { ok: false, issues }
  }

  return { ok: true, issues: [] }
}
