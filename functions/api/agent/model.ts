import OpenAI from "openai"
import { GoogleGenAI } from "@google/genai"
import type { Provider, Env, StreamChunk } from "./types"
import { DEFAULT_MODELS, OPENAI_MODELS_LIST, GEMINI_MODELS_LIST, DEEPSEEK_MODELS_LIST, DEEPSEEK_BASE_URL } from "./types"
import type { Logger } from "../utils/logger"

interface StreamResponseResult {
  textContent: string
  reasoningText: string
  toolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }>
  usage: { promptTokens: number; completionTokens: number; totalTokens: number }
  finishReason: string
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
  "o3", "o3-mini", "o4-mini",
])

const REASONING_MODELS_GEMINI = new Set([
  "gemini-3.6-flash",
])

const REASONING_MODELS_DEEPSEEK = new Set([
  "deepseek-v4-flash",
])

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

export function selectProvider(
  modelPreference: string,
  options: { hasOpenAI: boolean; hasGemini: boolean; hasDeepSeek: boolean; userPlan?: string },
): { provider: Provider; modelName?: string } {
  const { hasOpenAI, hasGemini, hasDeepSeek, userPlan } = options

  if (modelPreference === "auto") {
    // Premium users default to DeepSeek V4 Flash when a key is configured.
    if (userPlan === "premium" && hasDeepSeek) return { provider: "deepseek" }
    if (hasOpenAI) return { provider: "openai" }
    if (hasGemini) return { provider: "gemini" }
    if (hasDeepSeek) return { provider: "deepseek" }
    return { provider: "openai" }
  }

  if (OPENAI_MODELS_LIST.includes(modelPreference)) {
    return { provider: "openai", modelName: modelPreference }
  }
  if (GEMINI_MODELS_LIST.includes(modelPreference)) {
    return { provider: "gemini", modelName: modelPreference }
  }
  if (DEEPSEEK_MODELS_LIST.includes(modelPreference)) {
    return { provider: "deepseek", modelName: modelPreference }
  }

  return { provider: "openai" }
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
      const content = typeof msg.content === "string" ? msg.content : extractTextFromParts(msg.content)
      result.push({ role: "user", content })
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

function extractTextFromParts(parts: any): string {
  if (typeof parts === "string") return parts
  if (!Array.isArray(parts)) return ""
  return parts
    .filter((p: any) => p?.type === "text")
    .map((p: any) => p.text)
    .join("\n")
}

export function convertToGeminiMessages(systemPrompt: string, messages: any[]): {
  contents: any[]
  systemInstruction?: any
} {
  const contents: any[] = []

  for (const msg of messages) {
    if (!msg || typeof msg !== "object") continue

    if (msg.role === "user") {
      const text = typeof msg.content === "string" ? msg.content : extractTextFromParts(msg.content)
      contents.push({ role: "user", parts: [{ text }] })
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
      for (const part of parts) {
        if (!part || typeof part !== "object") continue
        if (part.type === "tool-result") {
          const output = part.output?.value ?? part.result ?? {}
          contents.push({
            role: "function",
            parts: [{
              functionResponse: {
                name: part.toolName || "unknown",
                response: typeof output === "object" ? output : { result: output },
              },
            }],
          })
        }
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

export function convertToGeminiTools(toolDefs: any[]): any[] {
  return [{
    functionDeclarations: toolDefs.map(t => ({
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    })),
  }]
}

export async function streamOpenAI(
  params: StreamResponseParams,
): Promise<StreamResponseResult> {
  const { provider = "openai", modelName, systemPrompt, messages, tools, apiKey, signal, logger, onChunk, reasoningEffort } = params

  const isDeepSeek = provider === "deepseek"
  const openai = new OpenAI({ apiKey, ...(isDeepSeek ? { baseURL: DEEPSEEK_BASE_URL } : {}) })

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
    createParams.reasoning_effort = openaiEffort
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
  if (openaiTools?.length && params.forceToolChoice) {
    createParams.tool_choice = "required"
  }

  const stream = await openai.chat.completions.create(createParams, { signal })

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
    for await (const chunk of stream) {
      if (signal?.aborted) break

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
    if (err.name === "AbortError") {
      logger.warn("OpenAI stream aborted")
    } else {
      throw err
    }
  }

  const toolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }> = []
  for (const [, tc] of accumulatedToolCalls) {
    try {
      const parsed = JSON.parse(tc.args)
      toolCalls.push({ id: tc.id, name: tc.name, args: parsed })
    } catch (e) {
      logger.warn("[model] failed to parse tool call args", { error: String(e), toolName: tc.name })
      toolCalls.push({ id: tc.id, name: tc.name, args: {} })
    }
  }

  return { textContent: textParts.join(""), reasoningText: reasoningTextParts.join(""), toolCalls, usage, finishReason }
}

export async function streamGemini(
  params: StreamResponseParams,
): Promise<StreamResponseResult> {
  const { modelName, systemPrompt, messages, tools, apiKey, signal, logger, onChunk, reasoningEffort } = params

  const ai = new GoogleGenAI({ apiKey })

  const { contents, systemInstruction } = convertToGeminiMessages(systemPrompt, messages)
  const geminiTools = tools.length > 0 ? convertToGeminiTools(tools) : undefined

  const { geminiThinking } = mapReasoningEffort(reasoningEffort)
  const reasoningSupported = supportsReasoning(modelName, "gemini")

  const response = await ai.models.generateContentStream({
    model: modelName,
    contents,
    config: {
      systemInstruction,
      tools: geminiTools,
      temperature: 0.4,
      ...(reasoningSupported && geminiThinking ? { thinkingConfig: { includeThoughts: true } } : {}),
    },
  })

  let finishReason = "stop"
  let usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
  const toolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }> = []
  const textParts: string[] = []
  const reasoningTextParts: string[] = []

  try {
    for await (const chunk of response) {
      if (signal?.aborted) break

      if (chunk.text) {
        textParts.push(chunk.text)
        await onChunk({ type: "text", content: chunk.text })
      }

      const parts = chunk.candidates?.[0]?.content?.parts
      if (parts) {
        for (const part of parts) {
          if (part.thought && part.text) {
            reasoningTextParts.push(part.text)
            await onChunk({ type: "reasoning", content: part.text })
          }
        }
      }

      if (chunk.functionCalls) {
        for (const fc of chunk.functionCalls) {
          toolCalls.push({
            id: fc.id || `fc_${crypto.randomUUID().slice(0, 8)}`,
            name: fc.name || "unknown",
            args: (fc.args as Record<string, unknown>) || {},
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
  } catch (err: any) {
    if (err.name === "AbortError") {
      logger.warn("Gemini stream aborted")
    } else {
      throw err
    }
  }

  return { textContent: textParts.join(""), reasoningText: reasoningTextParts.join(""), toolCalls, usage, finishReason }
}

export async function generatePlanningText(
  provider: Provider,
  modelName: string,
  systemPrompt: string,
  messages: any[],
  apiKey: string,
  signal?: AbortSignal,
  onUsage?: (tokens: number) => void,
): Promise<string> {
  if (provider === "openai" || provider === "deepseek") {
    const isDeepSeek = provider === "deepseek"
    const openai = new OpenAI({ apiKey, ...(isDeepSeek ? { baseURL: DEEPSEEK_BASE_URL } : {}) })
    const completion = await openai.chat.completions.create({
      model: modelName,
      messages: [
        { role: "system", content: systemPrompt },
        ...messages.map(m => ({
          role: m.role === "assistant" ? "assistant" : m.role === "tool" ? "tool" : "user",
          content: typeof m.content === "string" ? m.content : JSON.stringify(m.content),
        })),
      ],
      temperature: 0.1,
      // DeepSeek uses max_tokens and skips the CoT for this background call —
      // it only needs the executable plan, faster and cheaper.
      ...(isDeepSeek
        ? { max_tokens: 1500, extra_body: { thinking: { type: "disabled" } } }
        : { max_completion_tokens: 1500 }),
    }, { signal })
    onUsage?.(completion.usage?.total_tokens ?? 0)
    return completion.choices[0]?.message?.content || ""
  }

  const ai = new GoogleGenAI({ apiKey })
  const response = await ai.models.generateContent({
    model: modelName,
    contents: messages.map(m => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: typeof m.content === "string" ? m.content : JSON.stringify(m.content) }],
    })),
    config: { systemInstruction: systemPrompt, maxOutputTokens: 1500 },
  })
  onUsage?.(response.usageMetadata?.totalTokenCount ?? 0)
  return response.text || ""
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
  blocksSummary: string,
  apiKey: string,
  signal?: AbortSignal,
  onUsage?: (tokens: number) => void,
): Promise<VerificationResult> {
  const modelName = getDefaultModel(provider, true, env)

  const prompt = [
    "You are the final quality checker for a document-editing assistant. Documents are built from blocks that compile to a PDF.",
    "",
    "USER REQUEST:",
    userRequest.slice(0, 2000),
    "",
    "CHANGES MADE THIS TURN:",
    changesSummary.slice(0, 4000),
    "",
    "FINAL DOCUMENT (block summaries):",
    blocksSummary.slice(0, 8000),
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
      const openai = new OpenAI({ apiKey, ...(isDeepSeek ? { baseURL: DEEPSEEK_BASE_URL } : {}) })
      const completion = await openai.chat.completions.create({
        model: modelName,
        messages: [{ role: "system", content: prompt }],
        temperature: 0,
        ...(isDeepSeek
          ? { max_tokens: 500, extra_body: { thinking: { type: "disabled" } } }
          : { max_completion_tokens: 500 }),
      }, { signal })
      text = completion.choices[0]?.message?.content || ""
      onUsage?.(completion.usage?.total_tokens ?? 0)
    } else {
      const ai = new GoogleGenAI({ apiKey })
      const response = await ai.models.generateContent({
        model: modelName,
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        config: { temperature: 0, maxOutputTokens: 500 },
      })
      text = response.text || ""
      onUsage?.(response.usageMetadata?.totalTokenCount ?? 0)
    }
  } catch (err: any) {
    if (err?.name === "AbortError") return { ok: true, issues: [] }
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
