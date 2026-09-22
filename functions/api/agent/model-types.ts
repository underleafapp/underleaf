import type { Provider, Env, StreamChunk } from "./types"
import type { Logger } from "../utils/logger"

/** Provider-neutral message part at the model boundary. */
export interface AgentMessagePart {
  id?: string
  type: string
  text?: string
  name?: string
  toolName?: string
  args?: Record<string, unknown>
  result?: unknown
  input?: Record<string, unknown>
  output?: unknown
  /** Legacy provider result field retained while contexts are migrated. */
  response?: unknown
  toolCallId?: string
  url?: string
  contentType?: string
  filename?: string
  data?: string
}

/** Canonical conversation message shared by every provider adapter. */
export interface AgentMessage {
  id?: string
  turnId?: string
  createdAt?: number
  role: "user" | "assistant" | "tool"
  content: string | AgentMessagePart[]
}

/** Canonical tool declaration; provider-specific schemas are adapter output. */
export interface ToolDefinition {
  name: string
  description?: string
  parameters: Record<string, unknown>
}

export interface AgentToolCall {
  id: string
  name: string
  args: Record<string, unknown>
}

export interface AgentModelUsage {
  promptTokens: number
  completionTokens: number
  totalTokens: number
}

export interface StreamResponseResult {
  textContent: string
  reasoningText: string
  toolCalls: AgentToolCall[]
  usage: AgentModelUsage
  finishReason: string
}

export interface StreamResponseParams {
  provider: Provider
  modelName: string
  systemPrompt: string
  messages: readonly AgentMessage[]
  tools: readonly ToolDefinition[]
  apiKey: string
  signal?: AbortSignal
  logger: Logger
  onChunk: (chunk: StreamChunk) => Promise<void>
  reasoningEffort?: string
  forceToolChoice?: boolean
}

export type AgentModelResolution =
  | { ok: true; provider: "openai" | "gemini"; modelName: string; apiKeys: string[] }
  | { ok: false; error: "MODEL_UNAVAILABLE" | "PREMIUM_REQUIRED" }

export interface ModelCapabilities {
  reasoning: boolean
  pdf: boolean
  toolCalling: boolean
  transport: "responses" | "chat" | "gemini"
}

export type { Env, Logger }
