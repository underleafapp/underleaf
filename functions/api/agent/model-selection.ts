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

const API_KEY_FIELDS: Record<Provider, readonly [plural: keyof Env, single: keyof Env]> = {
  openai: ["OPENAI_API_KEYS", "OPENAI_API_KEY"],
  gemini: ["GEMINI_API_KEYS", "GEMINI_API_KEY"],
  deepseek: ["DEEPSEEK_API_KEYS", "DEEPSEEK_API_KEY"],
}

function splitApiKeys(value: unknown): string[] {
  if (typeof value !== "string") return []
  return value.split(",").map((key) => key.trim()).filter(Boolean)
}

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
  const [pluralField, singleField] = API_KEY_FIELDS[provider]
  if (typeof env[pluralField] === "string") return splitApiKeys(env[pluralField])
  return splitApiKeys(env[singleField])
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
  switch (provider) {
    case "openai":
      return cheap
        ? env?.OPENAI_MODEL_CHEAP || DEFAULT_MODELS.openaiCheap
        : env?.OPENAI_MODEL_DEFAULT || DEFAULT_MODELS.openaiDefault
    case "deepseek":
      return env?.DEEPSEEK_MODEL_DEFAULT || DEFAULT_MODELS.deepseekDefault
    case "gemini":
      return env?.GEMINI_MODEL_DEFAULT || DEFAULT_MODELS.geminiDefault
  }
}
