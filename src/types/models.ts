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
  "deepseek-v4-flash",
] as const

export type ModelId = typeof MODEL_IDS[number]

export interface ModelInfo {
  id: ModelId
  name: string
  provider: "openai" | "google" | "deepseek"
  supportsReasoning: boolean
  supportsVision: boolean
  reasoningEffortOptions?: ReasoningEffort[]
  defaultReasoningEffort?: ReasoningEffort
  description?: string
}

export type ReasoningEffort = "none" | "low" | "medium" | "high" | "xhigh" | "max"

const DEFAULT_REASONING_EFFORTS: ReasoningEffort[] = ["none", "low", "medium", "high", "xhigh", "max"]

export const MODEL_REGISTRY: Record<ModelId, ModelInfo> = {
  "gpt-5.4-mini": {
    id: "gpt-5.4-mini",
    name: "GPT-5.4 Mini",
    provider: "openai",
    supportsReasoning: false,
    supportsVision: false,
    description: "Intelligent model for complex document edits",
  },
  "gpt-5.4-nano": {
    id: "gpt-5.4-nano",
    name: "GPT-5.4 Nano",
    provider: "openai",
    supportsReasoning: false,
    supportsVision: false,
    description: "Ultra-fast model for quick block tweaks",
  },
  "gpt-5.4": {
    id: "gpt-5.4",
    name: "GPT-5.4",
    provider: "openai",
    supportsReasoning: false,
    supportsVision: false,
    description: "Flagship model for complex writing",
  },
  "gpt-5.6-sol": {
    id: "gpt-5.6-sol",
    name: "GPT-5.6 Sol",
    provider: "openai",
    supportsReasoning: false,
    supportsVision: false,
    description: "Advanced reasoning for structured docs",
  },
  "gpt-5.6-terra": {
    id: "gpt-5.6-terra",
    name: "GPT-5.6 Terra",
    provider: "openai",
    supportsReasoning: false,
    supportsVision: false,
    description: "High-speed model for creative layouts",
  },
  "gpt-5.6-luna": {
    id: "gpt-5.6-luna",
    name: "GPT-5.6 Luna",
    provider: "openai",
    supportsReasoning: true,
    supportsVision: true,
    reasoningEffortOptions: ["low", "medium", "high"],
    defaultReasoningEffort: "medium",
    description: "Multimodal model for precise document edits",
  },
  "o3": {
    id: "o3",
    name: "O3",
    provider: "openai",
    supportsReasoning: true,
    supportsVision: false,
    reasoningEffortOptions: DEFAULT_REASONING_EFFORTS,
    defaultReasoningEffort: "medium",
    description: "Deep reasoning engine for STEM & math",
  },
  "o3-mini": {
    id: "o3-mini",
    name: "O3 Mini",
    provider: "openai",
    supportsReasoning: true,
    supportsVision: false,
    reasoningEffortOptions: DEFAULT_REASONING_EFFORTS,
    defaultReasoningEffort: "medium",
    description: "Fast reasoning for code & math",
  },
  "o4-mini": {
    id: "o4-mini",
    name: "O4 Mini",
    provider: "openai",
    supportsReasoning: true,
    supportsVision: false,
    reasoningEffortOptions: DEFAULT_REASONING_EFFORTS,
    defaultReasoningEffort: "medium",
    description: "Compact reasoning for rapid logic tasks",
  },
  "gemini-3.6-flash": {
    id: "gemini-3.6-flash",
    name: "Gemini 3.6 Flash",
    provider: "google",
    supportsReasoning: true,
    supportsVision: true,
    reasoningEffortOptions: ["low", "medium", "high"],
    defaultReasoningEffort: "medium",
    description: "Fast multimodal model with reasoning",
  },
  "gemini-3.5-flash-lite": {
    id: "gemini-3.5-flash-lite",
    name: "Gemini 3.5 Flash Lite",
    provider: "google",
    supportsReasoning: false,
    supportsVision: true,
    description: "Default free model for basic edits",
  },
  "deepseek-v4-flash": {
    id: "deepseek-v4-flash",
    name: "DeepSeek V4 Flash",
    provider: "deepseek",
    supportsReasoning: true,
    supportsVision: false,
    reasoningEffortOptions: ["none", "low", "high", "max"],
    defaultReasoningEffort: "low",
    description: "Advanced reasoning model for complex documents",
  },
}
