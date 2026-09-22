import type { AgentReasoningEffort, CanonicalAttachment, QueuedSubmission, TurnSteer } from "@/contracts/agent/protocol"

export type AgentQueueTurnPhase = "idle" | "queued" | "running" | "waiting_user" | "waiting_compile" | "waiting_continue" | "committing" | "completed" | "failed" | "cancelled"

export interface UseAgentQueueOptions {
  sessionId: string | null
  draftId: string | null
  effectiveUserId?: string
  activeTurnId: string | null
  turnPhase: AgentQueueTurnPhase
  hasDocumentConflict: boolean
  isExistingSession?: boolean
  onStartQueuedTurn: (submissionId?: string) => Promise<boolean>
}

export interface UseAgentQueueReturn {
  submissions: QueuedSubmission[]
  queueRevision: number
  isLoading: boolean
  isPromoting: boolean
  isDrainingPaused: boolean
  pauseReason: "conflict" | "turn_failed" | "turn_cancelled" | null
  lastFollowUpMode: "queue" | "steer"
  pendingSteers: TurnSteer[]
  lastRemovedItem: QueuedSubmission | null
  fetchQueue: () => Promise<void>
  enqueue: (text: string, attachments?: CanonicalAttachment[], modelPreference?: string, reasoningEffort?: AgentReasoningEffort) => Promise<{ ok: boolean; submission?: QueuedSubmission; error?: string }>
  editSubmission: (submissionId: string, updates: { message?: string; attachments?: CanonicalAttachment[]; modelPreference?: string; reasoningEffort?: AgentReasoningEffort }) => Promise<boolean>
  removeSubmission: (submissionId: string) => Promise<boolean>
  restoreSubmission: (submissionId: string) => Promise<boolean>
  reorderSubmissions: (orderedSubmissionIds: string[]) => Promise<boolean>
  steerActiveTurn: (input: string, attachments?: CanonicalAttachment[]) => Promise<{ ok: boolean; error?: string; rejectionReason?: "TURN_ALREADY_TERMINAL" | "NO_ACTIVE_TURN"; steer?: TurnSteer }>
  setLastFollowUpMode: (mode: "queue" | "steer") => void
  promoteNext: (submissionId?: string, force?: boolean) => Promise<boolean>
  resumeDraining: () => void
  markSteerApplied: (steerId: string) => void
}
