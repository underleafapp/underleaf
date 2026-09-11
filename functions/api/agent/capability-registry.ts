import type { ModelCapabilities } from "./model-types"
import type { Provider } from "./types"

export interface CapabilityEntry {
  provider: Provider
  pattern: RegExp
  capabilities: Partial<ModelCapabilities>
}

const REGISTRY: readonly CapabilityEntry[] = [
  {
    provider: "openai",
    pattern: /^(?:o[34](?:-mini)?|gpt-5\.6-luna)$/,
    capabilities: { reasoning: true },
  },
  {
    provider: "gemini",
    pattern: /^gemini-3\.6-flash$/,
    capabilities: { reasoning: true },
  },
  {
    provider: "deepseek",
    pattern: /^deepseek-v4-flash$/,
    capabilities: { reasoning: true, transport: "chat" },
  },
]

function defaultsFor(provider: Provider): ModelCapabilities {
  return {
    reasoning: false,
    pdf: provider === "openai" || provider === "gemini",
    toolCalling: true,
    transport: provider === "gemini" ? "gemini" : provider === "deepseek" ? "chat" : "responses",
  }
}

/** Resolve provider behavior from one extensible model capability registry. */
export function getModelCapabilities(provider: Provider, modelName: string): ModelCapabilities {
  const defaults = defaultsFor(provider)
  const match = REGISTRY.find((entry) => entry.provider === provider && entry.pattern.test(modelName))
  return { ...defaults, ...match?.capabilities }
}

export function supportsModelCapability(
  provider: Provider,
  modelName: string,
  capability: keyof ModelCapabilities,
): boolean {
  return Boolean(getModelCapabilities(provider, modelName)[capability])
}

export function registeredModelCapabilities(): readonly CapabilityEntry[] {
  return REGISTRY
}
