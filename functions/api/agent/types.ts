export interface Env {
  AGENT_SESSIONS: KVNamespace
  DB: D1Database
  DATA_BUCKET?: R2Bucket
  GEMINI_API_KEY?: string
  GEMINI_API_KEYS?: string
  OPENAI_API_KEY?: string
  OPENAI_API_KEYS?: string
  DEEPSEEK_API_KEY?: string
  DEEPSEEK_API_KEYS?: string
  OPENAI_MODEL_CHEAP?: string
  OPENAI_MODEL_DEFAULT?: string
  GEMINI_MODEL_DEFAULT?: string
  DEEPSEEK_MODEL_DEFAULT?: string
  OPENAI_MODELS?: string
  GEMINI_MODELS?: string
  DEEPSEEK_MODELS?: string
}

export const DEFAULT_MODELS = { openaiCheap: "gpt-5.4-nano", openaiDefault: "gpt-5.4-mini", geminiDefault: "gemini-3.5-flash-lite", deepseekDefault: "deepseek-v4-flash" }
export const PREMIUM_AGENT_MODEL = "gpt-5.6-luna"
export const PREMIUM_AGENT_MODELS = [PREMIUM_AGENT_MODEL, "gpt-5.4-mini"] as const
export const OPENAI_MODELS_LIST = ["gpt-5.4-mini", "gpt-5.4-nano", "gpt-5.4", "gpt-5.6-sol", "gpt-5.6-terra", "gpt-5.6-luna", "o3", "o3-mini", "o4-mini"]
export const GEMINI_MODELS_LIST = ["gemini-3.6-flash", "gemini-3.5-flash-lite"]
export const DEEPSEEK_MODELS_LIST = ["deepseek-v4-flash"]
export const DEEPSEEK_BASE_URL = "https://api.deepseek.com"

import type {
  DocumentContent as ValidatedDocumentContent,
  ServerPublishingSettings as ValidatedPublishingSettings,
  ServerVariableDefinition as VariableDefinition,
} from "../utils/document-validation"
import type { AgentTurnStatus } from "../../../src/types/agent-protocol"

export type DocumentContent = ValidatedDocumentContent
export type PublishingSettings = ValidatedPublishingSettings
export type { VariableDefinition }

export interface SessionMessagePart {
  /** Stable identity for tool/attachment parts when a message is reconciled. */
  id?: string
  turnId?: string
  type: string
  text?: string
  toolName?: string
  args?: Record<string, unknown>
  result?: unknown
  input?: Record<string, unknown>
  output?: Record<string, unknown>
  toolCallId?: string
  url?: string
  contentType?: string
  filename?: string
  data?: string
}

export interface SessionMessage {
  id?: string
  turnId?: string
  createdAt?: number
  role: "user" | "assistant" | "tool"
  content: string | SessionMessagePart[]
}

export interface Session {
  id: string
  /** Monotonic persistence revision used for optimistic concurrency. */
  revision?: number
  draftId?: string
  messages: SessionMessage[]
  content: DocumentContent
  title: string
  /** Conversation label; document `title` remains document metadata. */
  conversationTitle?: string
  publishing: PublishingSettings
  variables: VariableDefinition[]
  documentRevision?: number
  documentCloudVersion?: number
  documentDigest?: string
  status: "active" | "waiting" | "complete"
  updatedAt: number
  compilationFixCount?: number
  turnIndex?: number
  lessons?: string[]
  agentContinuationToken?: string | null
  agentContinuationReason?: "step_limit" | "timeout" | null
  agentContinuationCount?: number
  agentContinuationExpiresAt?: number | null
  agentContinuationClaimId?: string | null
  agentContinuationClaimedUntil?: number | null
  activeTurnId?: string | null
  activeTurnStatus?: AgentTurnStatus | null
  activeTurnErrorCode?: string | null
  activeTurnErrorMessage?: string | null
  activeTurnUpdatedAt?: number | null
}

export type TaskComplexity = "simple" | "complex" | "approval"
export type Provider = "openai" | "gemini" | "deepseek"

export interface StreamChunk {
  type: "text" | "tool_call" | "finish" | "reasoning"
  content?: string
  toolCallId?: string
  toolName?: string
  args?: string
  finishReason?: string
  usage?: { promptTokens: number; completionTokens: number }
}
