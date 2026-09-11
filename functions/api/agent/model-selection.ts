import type { Env, Provider } from "./types"
import {
  DEFAULT_MODELS,
  OPENAI_MODELS_LIST,
  GEMINI_MODELS_LIST,
  DEEPSEEK_MODELS_LIST,
  PREMIUM_AGENT_MODEL,
  PREMIUM_AGENT_MODELS,
} from "./types"
import type { AgentModelResolution } from "./model-types"

/** Backwards-compatible provider selector for legacy callers. */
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

export function getApiKeys(env: Env, provider: Provider): string[] {
  if (provider === "openai") {
    const keys = typeof env.OPENAI_API_KEYS === "string"
      ? env.OPENAI_API_KEYS.split(",").map((key) => key.trim()).filter(Boolean)
      : env.OPENAI_API_KEY ? [env.OPENAI_API_KEY] : []
    return keys
  }
  if (provider === "deepseek") {
    const keys = typeof env.DEEPSEEK_API_KEYS === "string"
      ? env.DEEPSEEK_API_KEYS.split(",").map((key) => key.trim()).filter(Boolean)
      : env.DEEPSEEK_API_KEY ? [env.DEEPSEEK_API_KEY] : []
    return keys
  }
  const keys = typeof env.GEMINI_API_KEYS === "string"
    ? env.GEMINI_API_KEYS.split(",").map((key) => key.trim()).filter(Boolean)
    : env.GEMINI_API_KEY ? [env.GEMINI_API_KEY] : []
  return keys
}

/** Resolve the single primary model according to plan and key availability. */
export function resolveAgentModel(modelPreference: string, userPlan: string, env: Env): AgentModelResolution {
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
  if (provider === "openai") return cheap ? env?.OPENAI_MODEL_CHEAP || DEFAULT_MODELS.openaiCheap : env?.OPENAI_MODEL_DEFAULT || DEFAULT_MODELS.openaiDefault
  if (provider === "deepseek") return env?.DEEPSEEK_MODEL_DEFAULT || DEFAULT_MODELS.deepseekDefault
  return env?.GEMINI_MODEL_DEFAULT || DEFAULT_MODELS.geminiDefault
}
