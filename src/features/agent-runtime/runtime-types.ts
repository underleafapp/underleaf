import type { Dispatch, MutableRefObject, SetStateAction } from "react"
import type { PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import type { PublishingSettings, VariableDefinition } from "@/contracts/document/schema"
import type { QueuedSubmission } from "@/contracts/agent/protocol"
import type { AgentChatMessage, AgentControllerAction, AgentControllerState } from "@/components/agent-controller"
import type { InputAttachment } from "@/components/chat-input"
import type { ParsedAttachment } from "@/components/chat-message"
import type { ReasoningEffort } from "@/types/models"

export interface AgentSnapshotState {
  content: Value
  title: string
  publishing: PublishingSettings
  variables: VariableDefinition[]
}

export interface AgentInsertOperation {
  type: "insertNodes"
  nodes: unknown[]
  beforeId?: string
  afterId?: string
}

export interface AgentRuntimeQueuePort {
  submissions: QueuedSubmission[]
  markSteerApplied: (steerId: string) => void
  promoteNext: (submissionId?: string, force?: boolean) => Promise<boolean>
}

export interface AgentRuntimeOptions {
  editor?: PlateEditor
  content: Value
  title: string
  publishing: PublishingSettings
  variables: VariableDefinition[]
  saveNow?: () => Promise<void>
  saveBarrier?: () => Promise<{ success: boolean; version: number }>
  suppliedSessionId?: string | null
  onSessionIdChange?: (id: string | null) => void
  draftId: string
  onStatusChange?: (status: "idle" | "thinking" | "waiting" | "compiling") => void
  onComplete?: (
    title: string,
    publishing: PublishingSettings,
    content?: Value,
    variables?: VariableDefinition[],
  ) => Promise<{ success: boolean; error?: string; diagnostics?: unknown[] }>
  onAuthRequired?: () => void
  modelPreference: string
  reasoningEffort: ReasoningEffort
  user: { plan: string } | null
  effectiveUserId: string
  onTitleChange: (title: string) => void
  onPublishingChange?: (publishing: PublishingSettings) => void
  onVariablesChange?: (variables: VariableDefinition[]) => void
  onStateSnapshot?: (state: AgentSnapshotState) => unknown | Promise<unknown>
  onOperation?: (operation: AgentInsertOperation) => unknown
  queueRef: MutableRefObject<AgentRuntimeQueuePort | null>
}

export interface AgentRuntimeResult {
  state: AgentControllerState
  sessionId: string | null
  authOpen: boolean
  setAuthOpen: (open: boolean) => void
  selectedModelPreference: string
  setSelectedModelPreference: (preference: string) => void
  compileRetryNeeded: boolean
  conflictState: AgentRuntimeConflict | null
  startTurn: (text: string, attachments?: InputAttachment[]) => Promise<boolean>
  startQueuedTurn: (submissionId?: string) => Promise<boolean>
  answerQuestion: (answer: string) => void
  continueTurn: () => void
  cancelTurn: () => Promise<void>
  handleInsertAttachment: (attachment: ParsedAttachment) => void
  handleApplyConflict: () => Promise<void>
  handleDiscardConflict: () => Promise<void>
  retryTurn: () => void
  requireAuth: () => void
  serverConfirmedSessionRef: MutableRefObject<boolean>
}

export interface AgentRuntimeConflict {
  stagedSnapshot: {
    title: string
    content: unknown[]
    publishing: Record<string, unknown>
    variables: unknown[]
    cloudVersion: number
    digest?: string
  }
  baseDraftDigest: string
}

export type AgentRuntimeDispatch = Dispatch<AgentControllerAction>
export type AgentRuntimeSetter<T> = (value: SetStateAction<T>) => void
export type AgentRuntimeMessage = AgentChatMessage
