import type { DocumentSnapshotV2 } from "@/types/agent-protocol"
import type { InputAttachment } from "./chat-input"
import type { ParsedAttachment } from "./chat-message"

export type TurnPhase =
  | "idle"
  | "queued"
  | "running"
  | "waiting_user"
  | "waiting_compile"
  | "waiting_continue"
  | "committing"
  | "completed"
  | "failed"
  | "cancelled"

export type AgentTurnPhase = TurnPhase

export interface AgentChatMessage {
  id: string
  turnId?: string
  role: "user" | "assistant"
  kind: "text" | "activity" | "question" | "warning" | "error"
  text: string
  attachments?: ParsedAttachment[]
  question?: string
  questionId?: string
  options?: string[]
}

export interface QueuedTurnMessage {
  text: string
  attachments?: InputAttachment[]
}

export interface AgentControllerState {
  phase: TurnPhase
  activeTurnId: string | null
  lastEventId: number
  eventSequenceGap: boolean
  queuedMessage: QueuedTurnMessage | null
  messages: AgentChatMessage[]
  pendingCompletionMessage: AgentChatMessage | null
  currentActivity: { kind: string; message: string } | null
  currentStatusMessage: string | null
  activeQuestion: { questionId: string; question: string; options?: string[]; resumeToken: string } | null
  activeCompileRequest: { resumeToken: string; attempt: number; snapshot?: { version: number; digest: string } } | null
  activeContinuation: { resumeToken: string; reason: "step_limit" | "timeout"; expiresAt: number } | null
  terminalSnapshot: { version: number; digest: string } | null
  terminalSnapshotMetadata: { version: number; digest: string } | null
  terminalDocument: DocumentSnapshotV2 | null
  error: { code: string; message: string; retryable?: boolean; retryAfter?: number } | null
}
