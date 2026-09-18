import { useRef } from "react"
import type { PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import type { PublishingSettings, VariableDefinition } from "@/contracts/document/schema"
import { useAuth } from "@/lib/auth"
import type { ReasoningEffort } from "@/types/models"
import { useAgentQueue } from "@/hooks/use-agent-queue"
import { AgentChatView } from "@/features/agent-runtime/agent-chat-view"
import { useAgentRuntime } from "@/features/agent-runtime/use-agent-runtime"
import type { AgentInsertOperation, AgentSnapshotState, AgentRuntimeQueuePort } from "@/features/agent-runtime/runtime-types"

export type { AgentSnapshotState }

export type PlateAgentOperation =
  | AgentInsertOperation
  | { type: "replaceNode"; nodeId: string; node: unknown }
  | { type: "removeNodes"; nodeIds: string[] }
  | { type: "moveNodes"; nodeIds: string[]; beforeId?: string; afterId?: string }
  | { type: "selectTemplate"; nodes?: unknown[]; publishing?: Record<string, unknown> }
  | { type: "setTitle"; title: string }
  | { type: "setPublishing"; publishing: Record<string, unknown> }
  | { type: "setVariables"; variables: unknown[] }

export interface AgentChatProps {
  editor?: PlateEditor
  saveNow?: () => Promise<void>
  saveBarrier?: () => Promise<{ success: boolean; version: number }>
  content?: Value
  title: string
  publishing?: PublishingSettings
  variables?: VariableDefinition[]
  onTitleChange: (title: string) => void
  onPublishingChange?: (publishing: PublishingSettings) => void
  onVariablesChange?: (variables: VariableDefinition[]) => void
  sessionId?: string | null
  onSessionIdChange?: (id: string | null) => void
  draftId?: string
  onStatusChange?: (status: "idle" | "thinking" | "waiting" | "compiling") => void
  onComplete?: (
    title: string,
    publishing: PublishingSettings,
    content?: Value,
    variables?: VariableDefinition[],
  ) => Promise<{ success: boolean; error?: string; diagnostics?: unknown[] }>
  onAuthRequired?: () => void
  modelPreference?: string
  reasoningEffort?: ReasoningEffort
  onReasoningEffortChange?: (effort: ReasoningEffort) => void
  open?: boolean
  onOpenChange?: (open: boolean) => void
  hideTrigger?: boolean
  embedded?: boolean
  active?: boolean
  documentRevision?: number
  documentCloudVersion?: number
  onContentChange?: (content: Value) => void
  onOperation?: (operation: PlateAgentOperation) => unknown
  onStateSnapshot?: (state: AgentSnapshotState) => unknown | Promise<unknown>
  /** Focus and scope the composer when the agent is opened from a block menu. */
  initialPrompt?: { id: string; blockIds: string[] } | null
}

export function AgentChat({
  editor,
  saveNow,
  saveBarrier,
  content = [],
  title,
  publishing = {},
  variables = [],
  onTitleChange,
  onPublishingChange,
  onVariablesChange,
  sessionId: suppliedSessionId,
  onSessionIdChange,
  draftId = "draft",
  onStatusChange,
  onComplete,
  onAuthRequired,
  modelPreference = "auto",
  reasoningEffort = "medium",
  onReasoningEffortChange,
  open,
  onOpenChange,
  hideTrigger = false,
  embedded = false,
  onOperation,
  onStateSnapshot,
  initialPrompt,
}: AgentChatProps) {
  const { user, effectiveUserId } = useAuth()
  const queueRef = useRef<AgentRuntimeQueuePort | null>(null)
  const runtime = useAgentRuntime({
    editor,
    content,
    title,
    publishing,
    variables,
    saveNow,
    saveBarrier,
    suppliedSessionId,
    onSessionIdChange,
    draftId,
    onStatusChange,
    onComplete,
    onAuthRequired,
    modelPreference,
    reasoningEffort,
    user,
    effectiveUserId,
    onTitleChange,
    onPublishingChange,
    onVariablesChange,
    onStateSnapshot,
    onOperation: (operation) => onOperation?.(operation),
    scopeBlockIds: initialPrompt?.blockIds,
    queueRef,
  })
  const queue = useAgentQueue({
    sessionId: runtime.sessionId,
    draftId,
    effectiveUserId,
    activeTurnId: runtime.state.activeTurnId,
    turnPhase: runtime.state.phase,
    hasDocumentConflict: Boolean(runtime.conflictState),
    isExistingSession: Boolean(suppliedSessionId || runtime.serverConfirmedSessionRef.current),
    onStartQueuedTurn: runtime.startQueuedTurn,
  })
  queueRef.current = queue

  return <AgentChatView runtime={runtime} queue={queue} user={user} reasoningEffort={reasoningEffort} onReasoningEffortChange={onReasoningEffortChange} open={open} onOpenChange={onOpenChange} hideTrigger={hideTrigger} embedded={embedded} initialPrompt={initialPrompt} />
}
