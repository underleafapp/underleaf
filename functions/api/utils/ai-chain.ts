import type { Logger } from "./logger"

export type AiProvider = "groq" | "gemini" | "openai"

export const GROQ_BASE_URL = "https://api.groq.com/openai/v1"

export const AI_CHAIN_MODELS: Record<AiProvider, string> = {
  groq: "llama-3.3-70b-versatile",
  gemini: "gemini-3.5-flash-lite",
  openai: "gpt-5.4-nano",
}

export class NoAiServiceConfiguredError extends Error {
  constructor() {
    super("No AI service configured")
    this.name = "NoAiServiceConfiguredError"
  }
}

export class AllProvidersFailedError extends Error {
  lastError: string
  constructor(lastError: string) {
    super(`All AI providers failed: ${lastError || "unknown error"}`)
    this.name = "AllProvidersFailedError"
    this.lastError = lastError
  }
}

export interface AiChainEnv {
  GROQ_API_KEY?: string
  GEMINI_API_KEY?: string
  GEMINI_API_KEYS?: string
  OPENAI_API_KEY?: string
  OPENAI_API_KEYS?: string
}

export interface AiChainOptions {
  systemPrompt: string
  userContent: string
  maxTokens: number
  temperature?: number
  accept?: (text: string) => boolean
  /** Request provider-native JSON output when a schema is available. */
  structured?: {
    name: string
    schema: Record<string, unknown>
  }
}

function normalizedKey(value: string | undefined): string | undefined {
  const key = value?.trim()
  return key || undefined
}

function firstKey(single: string | undefined, list: string | undefined): string | undefined {
  const direct = normalizedKey(single)
  if (direct) return direct
  if (typeof list !== "string") return undefined
  return list.split(",").map((key) => key.trim()).find(Boolean)
}

async function generateWithGroq(apiKey: string, opts: AiChainOptions): Promise<string> {
  const { default: OpenAI } = await import("openai")
  const groq = new OpenAI({ baseURL: GROQ_BASE_URL, apiKey })
  const completion = await groq.chat.completions.create({
    model: AI_CHAIN_MODELS.groq,
    messages: [
      { role: "system", content: opts.systemPrompt },
      { role: "user", content: opts.userContent },
    ],
    temperature: opts.temperature ?? 0.3,
    max_tokens: opts.maxTokens,
    ...(opts.structured ? { response_format: { type: "json_object" } } : {}),
  })
  return completion.choices[0]?.message?.content?.trim() || ""
}

async function generateWithGemini(apiKey: string, opts: AiChainOptions): Promise<string> {
  const { GoogleGenAI } = await import("@google/genai")
  const ai = new GoogleGenAI({ apiKey })
  const response = await ai.models.generateContent({
    model: AI_CHAIN_MODELS.gemini,
    contents: opts.userContent,
    config: {
      systemInstruction: opts.systemPrompt,
      maxOutputTokens: opts.maxTokens,
      temperature: opts.temperature ?? 0.3,
      ...(opts.structured ? {
        responseMimeType: "application/json",
        responseJsonSchema: opts.structured.schema,
      } : {}),
    },
  })
  return response.text?.trim() || ""
}

async function generateWithOpenAI(apiKey: string, opts: AiChainOptions): Promise<string> {
  const { default: OpenAI } = await import("openai")
  const openai = new OpenAI({ apiKey })
  const completion = await openai.chat.completions.create({
    model: AI_CHAIN_MODELS.openai,
    messages: [
      { role: "system", content: opts.systemPrompt },
      { role: "user", content: opts.userContent },
    ],
    temperature: opts.temperature ?? 0.3,
    max_tokens: opts.maxTokens,
    ...(opts.structured ? {
      response_format: {
        type: "json_schema",
        json_schema: {
          name: opts.structured.name,
          strict: true,
          schema: opts.structured.schema,
        },
      },
    } : {}),
  })
  return completion.choices[0]?.message?.content?.trim() || ""
}

interface ProviderAttempt {
  name: AiProvider
  run: () => Promise<string>
}

/**
 * Runs the unified provider chain in order — Groq, then Gemini, then OpenAI —
 * returning the first usable response. A provider that throws or returns text
 * rejected by `accept` (or empty text) falls through to the next provider.
 *
 * Returns `{ text, provider }` on success, `null` when at least one provider
 * completed but none produced usable text, and throws:
 * - `NoAiServiceConfiguredError` when no provider keys are configured
 * - `AllProvidersFailedError` when every provider errored
 */
export async function runAiChain(
  env: AiChainEnv,
  opts: AiChainOptions,
  logger: Pick<Logger, "warn">,
): Promise<{ text: string; provider: AiProvider } | null> {
  const providers: ProviderAttempt[] = []
  const groqKey = normalizedKey(env.GROQ_API_KEY)
  if (groqKey) providers.push({ name: "groq", run: () => generateWithGroq(groqKey, opts) })
  const geminiKey = firstKey(env.GEMINI_API_KEY, env.GEMINI_API_KEYS)
  if (geminiKey) providers.push({ name: "gemini", run: () => generateWithGemini(geminiKey, opts) })
  const openAiKey = firstKey(env.OPENAI_API_KEY, env.OPENAI_API_KEYS)
  if (openAiKey) providers.push({ name: "openai", run: () => generateWithOpenAI(openAiKey, opts) })

  if (providers.length === 0) {
    throw new NoAiServiceConfiguredError()
  }

  let completed = false
  let lastError = ""
  for (const provider of providers) {
    try {
      const text = await provider.run()
      completed = true
      if (opts.accept ? opts.accept(text) : text.length > 0) {
        return { text, provider: provider.name }
      }
      logger.warn("[ai-chain] provider returned unusable response", { provider: provider.name })
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err)
      logger.warn("[ai-chain] provider failed", { provider: provider.name, error: lastError })
    }
  }

  if (completed) return null
  throw new AllProvidersFailedError(lastError)
}
