import type {
  AgentTurnStatus,
  CanonicalAttachment,
  QueuedSubmission,
  TurnSteer,
} from "../../../../src/contracts/agent/protocol"

export interface AgentTurnRecordV3 {
  userId: string
  turnId: string
  sessionId: string
  draftId: string
  status: AgentTurnStatus
  inputHash: string
  baseDraftVersion: number
  baseDraftDigest: string
  r2CheckpointKey?: string
  checkpointVersion?: number
  checkpointDigest?: string
  leaseId?: string
  leaseExpiresAt?: number
  resumeToken?: string
  resumeKind?: "answer" | "compile_result" | "continue"
  resumePayload?: Record<string, unknown>
  lastEventId: number
  cancelRequested: boolean
  cancelRequestedAt?: number
  errorCode?: string
  errorMessage?: string
  acknowledgedAt?: number
  sourceQueueId?: string
  modelPreference?: string
  reasoningEffort?: string
  userPrompt?: string
  attachments?: string
  createdAt: number
  updatedAt: number
}

export interface SessionV3Record {
  userId: string
  id: string
  draftId: string
  conversationTitle: string
  activeTurnId?: string
  providerContextRef?: string
  createdAt: number
  updatedAt: number
}

export type { CanonicalAttachment, QueuedSubmission, TurnSteer }
