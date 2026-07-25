export const MODEL_IDS = [
  "gpt-5.4-mini",
  "gpt-5.4-nano",
  "gpt-5.4",
  "gpt-5.6-sol",
  "gpt-5.6-terra",
  "gpt-5.6-luna",
  "o3",
  "o3-mini",
  "o4-mini",
  "gemini-3.6-flash",
  "gemini-3.5-flash-lite",
] as const

export type ModelId = typeof MODEL_IDS[number]

export type ModelPreference = "auto" | ModelId

export interface ModelInfo {
  id: ModelId
  name: string
  provider: "openai" | "google"
  supportsReasoning: boolean
  reasoningEffortOptions?: ReasoningEffort[]
  defaultReasoningEffort?: ReasoningEffort
  serverKeyAvailable: boolean
  isCheap?: boolean
  description?: string
}

export type ReasoningEffort = "none" | "low" | "medium" | "high" | "xhigh" | "max"

const DEFAULT_REASONING_EFFORTS: ReasoningEffort[] = ["none", "low", "medium", "high", "xhigh", "max"]

export const MODEL_REGISTRY: Record<ModelId, ModelInfo> = {
  "gpt-5.4-mini": {
    id: "gpt-5.4-mini",
    name: "GPT-5.4 Mini",
    provider: "openai",
    supportsReasoning: true,
    reasoningEffortOptions: ["none", "low", "medium", "high", "xhigh"],
    defaultReasoningEffort: "medium",
    serverKeyAvailable: true,
    description: "Intelligent model for complex document edits",
  },
  "gpt-5.4-nano": {
    id: "gpt-5.4-nano",
    name: "GPT-5.4 Nano",
    provider: "openai",
    supportsReasoning: true,
    reasoningEffortOptions: ["none", "low", "medium", "high", "xhigh"],
    defaultReasoningEffort: "medium",
    serverKeyAvailable: true,
    isCheap: true,
    description: "Ultra-fast model for quick block tweaks",
  },
  "gpt-5.4": {
    id: "gpt-5.4",
    name: "GPT-5.4",
    provider: "openai",
    supportsReasoning: true,
    reasoningEffortOptions: ["none", "low", "medium", "high", "xhigh"],
    defaultReasoningEffort: "medium",
    serverKeyAvailable: false,
    description: "Flagship model for complex writing",
  },
  "gpt-5.6-sol": {
    id: "gpt-5.6-sol",
    name: "GPT-5.6 Sol",
    provider: "openai",
    supportsReasoning: true,
    reasoningEffortOptions: DEFAULT_REASONING_EFFORTS,
    defaultReasoningEffort: "medium",
    serverKeyAvailable: false,
    description: "Advanced reasoning for structured docs",
  },
  "gpt-5.6-terra": {
    id: "gpt-5.6-terra",
    name: "GPT-5.6 Terra",
    provider: "openai",
    supportsReasoning: true,
    reasoningEffortOptions: DEFAULT_REASONING_EFFORTS,
    defaultReasoningEffort: "medium",
    serverKeyAvailable: false,
    description: "High-speed model for creative layouts",
  },
  "gpt-5.6-luna": {
    id: "gpt-5.6-luna",
    name: "GPT-5.6 Luna",
    provider: "openai",
    supportsReasoning: true,
    reasoningEffortOptions: DEFAULT_REASONING_EFFORTS,
    defaultReasoningEffort: "medium",
    serverKeyAvailable: false,
    description: "Compact model for precise edits",
  },
  "o3": {
    id: "o3",
    name: "O3",
    provider: "openai",
    supportsReasoning: true,
    reasoningEffortOptions: DEFAULT_REASONING_EFFORTS,
    defaultReasoningEffort: "medium",
    serverKeyAvailable: false,
    description: "Deep reasoning engine for STEM & math",
  },
  "o3-mini": {
    id: "o3-mini",
    name: "O3 Mini",
    provider: "openai",
    supportsReasoning: true,
    reasoningEffortOptions: DEFAULT_REASONING_EFFORTS,
    defaultReasoningEffort: "medium",
    serverKeyAvailable: false,
    description: "Fast reasoning for code & math",
  },
  "o4-mini": {
    id: "o4-mini",
    name: "O4 Mini",
    provider: "openai",
    supportsReasoning: true,
    reasoningEffortOptions: DEFAULT_REASONING_EFFORTS,
    defaultReasoningEffort: "medium",
    serverKeyAvailable: false,
    description: "Compact reasoning for rapid logic tasks",
  },
  "gemini-3.6-flash": {
    id: "gemini-3.6-flash",
    name: "Gemini 3.6 Flash",
    provider: "google",
    supportsReasoning: true,
    reasoningEffortOptions: ["low", "medium", "high"],
    defaultReasoningEffort: "medium",
    serverKeyAvailable: false,
    description: "Fast multimodal model with reasoning",
  },
  "gemini-3.5-flash-lite": {
    id: "gemini-3.5-flash-lite",
    name: "Gemini 3.5 Flash Lite",
    provider: "google",
    supportsReasoning: true,
    reasoningEffortOptions: ["low", "medium", "high"],
    defaultReasoningEffort: "medium",
    serverKeyAvailable: true,
    description: "Default free model for basic edits. Shares limits with all users",
  },
}

export interface AvailableModel extends ModelInfo {
  locked: boolean
  lockedReason?: string
}

export function getAvailableModels(userPlan: string, hasOpenAiKey: boolean, hasGeminiKey: boolean = false): AvailableModel[] {
  const models: AvailableModel[] = []
  const canUseServerOpenAi = userPlan === "premium" || userPlan === "free"
  const isAnonymous = userPlan === "anonymous"

  for (const id of MODEL_IDS) {
    const info = MODEL_REGISTRY[id]

    if (info.provider === "openai" && !info.serverKeyAvailable && !hasOpenAiKey) continue

    if (info.provider === "google" && !info.serverKeyAvailable && !hasGeminiKey) continue

    if (info.provider === "openai" && isAnonymous && !hasOpenAiKey && info.serverKeyAvailable) {
      models.push({ ...info, locked: true, lockedReason: "Sign in to use" })
      continue
    }

    if (info.provider === "openai" && !hasOpenAiKey && !canUseServerOpenAi) continue

    models.push({ ...info, locked: false })
  }

  return models
}
