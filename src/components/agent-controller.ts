import type {
  AgentEvent,
  AgentTurnRecoveryPayload,
  DocumentSnapshotV2,
} from "@/types/agent-protocol"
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
  /** Completion text is held until the document commit barrier succeeds. */
  pendingCompletionMessage: AgentChatMessage | null
  currentActivity: { kind: string; message: string } | null
  currentStatusMessage: string | null
  activeQuestion: {
    questionId: string
    question: string
    options?: string[]
    resumeToken: string
  } | null
  activeCompileRequest: {
    resumeToken: string
    attempt: number
    snapshot?: { version: number; digest: string }
  } | null
  activeContinuation: {
    resumeToken: string
    reason: "step_limit" | "timeout"
    expiresAt: number
  } | null
  terminalSnapshot: {
    version: number
    digest: string
  } | null
  terminalSnapshotMetadata: {
    version: number
    digest: string
  } | null
  terminalDocument: DocumentSnapshotV2 | null
  error: {
    code: string
    message: string
    retryable?: boolean
    retryAfter?: number
  } | null
}

export const initialAgentState: AgentControllerState = {
  phase: "idle",
  activeTurnId: null,
  lastEventId: 0,
  eventSequenceGap: false,
  queuedMessage: null,
  messages: [],
  pendingCompletionMessage: null,
  currentActivity: null,
  currentStatusMessage: null,
  activeQuestion: null,
  activeCompileRequest: null,
  activeContinuation: null,
  terminalSnapshot: null,
  terminalSnapshotMetadata: null,
  terminalDocument: null,
  error: null,
}

export type AgentControllerAction =
  | { type: "REQUEST_FAILED"; code: string; message: string }
  | { type: "START_TURN"; turnId: string; userMessage?: AgentChatMessage }
  | { type: "START_QUEUED_TURN"; userMessage?: AgentChatMessage }
  | { type: "QUEUE_MESSAGE"; message: QueuedTurnMessage }
  | { type: "DEQUEUE_MESSAGE" }
  | { type: "CLEAR_QUEUE" }
  | { type: "APPLY_SSE_EVENT"; event: AgentEvent }
  | { type: "APPLY_RECOVERY"; payload: AgentTurnRecoveryPayload }
  | { type: "SET_MESSAGES"; messages: AgentChatMessage[] }
  | { type: "CLEAR_ACTIVE_QUESTION" }
  | { type: "CLEAR_ACTIVE_COMPILE" }
  | { type: "CLEAR_ACTIVE_CONTINUATION" }
  | { type: "BEGIN_COMMIT" }
  | { type: "SETTLE_TURN" }
  | { type: "RESET" }

export function agentReducer(
  state: AgentControllerState,
  action: AgentControllerAction,
): AgentControllerState {
  switch (action.type) {
    case "REQUEST_FAILED":
      return {
        ...state,
        phase: "failed",
        activeQuestion: null,
        activeCompileRequest: null,
        activeContinuation: null,
        pendingCompletionMessage: null,
        currentActivity: null,
        currentStatusMessage: null,
        error: { code: action.code, message: action.message, retryable: true },
        messages: [...state.messages, { id: `request-error-${state.activeTurnId}-${state.lastEventId}`, turnId: state.activeTurnId ?? undefined, role: "assistant", kind: "error", text: action.message }],
      }

    case "START_TURN": {
      const messages = action.userMessage
        ? [...state.messages, action.userMessage]
        : state.messages
      return {
        ...state,
        phase: "running",
        activeTurnId: action.turnId,
        lastEventId: 0,
        eventSequenceGap: false,
        messages,
        currentActivity: null,
        currentStatusMessage: null,
        activeQuestion: null,
        activeCompileRequest: null,
        activeContinuation: null,
        pendingCompletionMessage: null,
        terminalSnapshot: null,
        terminalSnapshotMetadata: null,
        terminalDocument: null,
        error: null,
      }
    }

    case "START_QUEUED_TURN": {
      const messages = action.userMessage
        ? [...state.messages, action.userMessage]
        : state.messages
      return {
        ...state,
        phase: "running",
        activeTurnId: null,
        lastEventId: 0,
        eventSequenceGap: false,
        messages,
        currentActivity: null,
        currentStatusMessage: null,
        activeQuestion: null,
        activeCompileRequest: null,
        activeContinuation: null,
        pendingCompletionMessage: null,
        terminalSnapshot: null,
        terminalSnapshotMetadata: null,
        terminalDocument: null,
        error: null,
      }
    }

    case "QUEUE_MESSAGE": {
      // Local queue accepts at most 1 message
      return {
        ...state,
        queuedMessage: action.message,
      }
    }

    case "DEQUEUE_MESSAGE": {
      return {
        ...state,
        queuedMessage: null,
      }
    }

    case "CLEAR_QUEUE": {
      return {
        ...state,
        queuedMessage: null,
      }
    }

    case "CLEAR_ACTIVE_QUESTION": {
      return {
        ...state,
        activeQuestion: null,
      }
    }

    case "CLEAR_ACTIVE_COMPILE": {
      return {
        ...state,
        activeCompileRequest: null,
      }
    }

    case "CLEAR_ACTIVE_CONTINUATION": {
      return {
        ...state,
        activeContinuation: null,
      }
    }

    case "BEGIN_COMMIT": {
      return {
        ...state,
        phase: "committing",
        currentActivity: { kind: "commit", message: "Applying and saving document changes…" },
        currentStatusMessage: null,
      }
    }

    case "SET_MESSAGES": {
      return {
        ...state,
        messages: action.messages,
      }
    }

    case "RESET": {
      return {
        ...initialAgentState,
      }
    }

    case "SETTLE_TURN": {
      const messages = state.pendingCompletionMessage
        ? [...state.messages, state.pendingCompletionMessage]
        : state.messages
      return {
        ...state,
        phase: "idle",
        activeTurnId: null,
        currentActivity: null,
        currentStatusMessage: null,
        activeQuestion: null,
        activeCompileRequest: null,
        activeContinuation: null,
        terminalSnapshot: null,
        terminalSnapshotMetadata: null,
        terminalDocument: null,
        pendingCompletionMessage: null,
        messages,
      }
    }

    case "APPLY_SSE_EVENT": {
      const { event } = action
      // Drop events belonging to a different turn
      if (state.activeTurnId && event.turnId !== state.activeTurnId) {
        return state
      }

      // Events are append-only within a turn. Replays must not duplicate
      // transcript entries, and gaps require authoritative recovery instead of
      // applying a potentially incomplete state transition.
      if (event.eventId <= state.lastEventId) return state
      if (event.eventId !== state.lastEventId + 1) {
        return { ...state, eventSequenceGap: true }
      }

      const nextLastEventId = event.eventId

      switch (event.type) {
        case "turn_started": {
          return {
            ...state,
            activeTurnId: event.turnId,
            phase: "running",
            activeQuestion: null,
            activeCompileRequest: null,
            activeContinuation: null,
            error: null,
            lastEventId: nextLastEventId,
            messages: state.messages.map((m) => (!m.turnId ? { ...m, turnId: event.turnId } : m)),
          }
        }

        case "status": {
          return {
            ...state,
            currentStatusMessage: event.message ?? null,
            lastEventId: nextLastEventId,
          }
        }

        case "activity": {
          return {
            ...state,
            currentActivity: { kind: event.kind, message: event.message },
            lastEventId: nextLastEventId,
          }
        }

        case "title_updated": {
          return {
            ...state,
            lastEventId: nextLastEventId,
          }
        }

        case "question": {
          const questionMessage: AgentChatMessage = {
            id: `msg-question-${event.questionId}`,
            turnId: event.turnId,
            role: "assistant",
            kind: "question",
            text: event.question,
            question: event.question,
            questionId: event.questionId,
            options: event.options,
          }
          return {
            ...state,
            phase: "waiting_user",
            activeQuestion: {
              questionId: event.questionId,
              question: event.question,
              options: event.options,
              resumeToken: event.resumeToken,
            },
            messages: [...state.messages, questionMessage],
            currentActivity: null,
            lastEventId: nextLastEventId,
          }
        }

        case "compile_requested": {
          return {
            ...state,
            phase: "waiting_compile",
            activeCompileRequest: {
              resumeToken: event.resumeToken,
              attempt: event.attempt,
              snapshot: event.snapshot,
            },
            currentActivity: { kind: "compile", message: "Verifying document compilation…" },
            lastEventId: nextLastEventId,
          }
        }

        case "continuation_available": {
          return {
            ...state,
            phase: "waiting_continue",
            activeContinuation: {
              resumeToken: event.resumeToken,
              reason: event.reason,
              expiresAt: event.expiresAt,
            },
            currentActivity: null,
            lastEventId: nextLastEventId,
          }
        }

        case "turn_finished": {
          const completionMessage = event.message
            ? {
              id: `msg-finished-${event.turnId}`,
              turnId: event.turnId,
              role: "assistant" as const,
              kind: "text" as const,
              text: event.message,
            }
            : null
          const messages = event.outcome === "completed" || !completionMessage
            ? state.messages
            : [...state.messages, completionMessage]
          return {
            ...state,
            phase: event.outcome,
            activeQuestion: event.outcome === "waiting_user" ? state.activeQuestion : null,
            activeCompileRequest: event.outcome === "waiting_compile" ? state.activeCompileRequest : null,
            activeContinuation: event.outcome === "waiting_continue" ? state.activeContinuation : null,
            terminalSnapshot: event.snapshot ?? null,
            terminalSnapshotMetadata: event.snapshot ?? null,
            terminalDocument: (event as any).document ?? null,
            currentActivity: null,
            currentStatusMessage: null,
            pendingCompletionMessage: event.outcome === "completed" ? completionMessage : null,
            messages,
            lastEventId: nextLastEventId,
          }
        }

        case "turn_failed": {
          const errorMessage: AgentChatMessage = {
            id: `msg-failed-${event.turnId}`,
            turnId: event.turnId,
            role: "assistant",
            kind: "error",
            text: event.message,
          }
          return {
            ...state,
            phase: "failed",
            activeTurnId: null,
            activeQuestion: null,
            activeCompileRequest: null,
            activeContinuation: null,            error: {
              code: event.code,
              message: event.message,
              retryable: event.retryable,
              retryAfter: event.retryAfter,
            },
            pendingCompletionMessage: null,
            currentActivity: null,
            currentStatusMessage: null,
            messages: [...state.messages, errorMessage],
            lastEventId: nextLastEventId,
          }
        }

        case "turn_cancelled": {
          const cancelMessage: AgentChatMessage = {
            id: `msg-cancelled-${event.turnId}`,
            turnId: event.turnId,
            role: "assistant",
            kind: "warning",
            text: event.message || "Turn was cancelled.",
          }
          return {
            ...state,
            phase: "cancelled",
            activeTurnId: null,
            activeQuestion: null,
            activeCompileRequest: null,
            activeContinuation: null,            currentActivity: null,
            currentStatusMessage: null,
            pendingCompletionMessage: null,
            messages: [...state.messages, cancelMessage],
            lastEventId: nextLastEventId,
          }
        }

        case "steer_applied": {
          const steerMessage: AgentChatMessage = {
            id: `msg-steer-${event.steerId}`,
            turnId: event.turnId,
            role: "user",
            kind: "text",
            text: event.message,
          }
          return {
            ...state,
            messages: [...state.messages, steerMessage],
            lastEventId: nextLastEventId,
          }
        }

        case "heartbeat": {
          return {
            ...state,
            lastEventId: nextLastEventId,
          }
        }

        default:
          return state
      }
    }

    case "APPLY_RECOVERY": {
      const { payload } = action
      const resolvedStatus = (payload.status || (payload as any).turn?.status || state.phase) as AgentTurnPhase
      const resolvedTurnId = payload.turnId || (payload as any).turnId || (payload as any).turn?.turnId || state.activeTurnId

      if (state.activeTurnId && resolvedTurnId !== state.activeTurnId) return state
      if (resolvedTurnId === state.activeTurnId && payload.lastEventId < state.lastEventId) return state
      let activeQuestion: AgentControllerState["activeQuestion"] = null
      let activeCompileRequest: AgentControllerState["activeCompileRequest"] = null
      let activeContinuation: AgentControllerState["activeContinuation"] = null

      if (payload.resumeState && ["waiting_user", "waiting_compile", "waiting_continue"].includes(resolvedStatus)) {
        if (payload.resumeState.kind === "answer" && payload.resumeState.questionId && payload.resumeState.question) {
          activeQuestion = {
            questionId: payload.resumeState.questionId,
            question: payload.resumeState.question,
            options: payload.resumeState.options,
            resumeToken: payload.resumeState.token,
          }
        } else if (payload.resumeState.kind === "compile_result") {
          activeCompileRequest = {
            resumeToken: payload.resumeState.token,
            attempt: payload.resumeState.attempt ?? 1,
            snapshot: {
              version: payload.snapshotMetadata?.checkpointVersion ?? payload.snapshotMetadata?.baseDraftVersion ?? 1,
              digest: payload.snapshotMetadata?.checkpointDigest ?? payload.snapshotMetadata?.baseDraftDigest ?? "",
            },
          }
        } else if (payload.resumeState.kind === "continue") {
          activeContinuation = {
            resumeToken: payload.resumeState.token,
            reason: "step_limit",
            expiresAt: Date.now() + 60_000,
          }
        }
      } else if (resolvedStatus === "waiting_user" && (payload as any).turn?.activeQuestion) {
        const q = (payload as any).turn.activeQuestion
        activeQuestion = {
          questionId: q.questionId,
          question: q.question,
          options: q.options,
          resumeToken: q.resumeToken,
        }
      }

      const rawMessages = (payload.messages ?? (payload as any).turn?.messages ?? []) as Array<any>
      let mappedMessages: AgentChatMessage[] = rawMessages
        .filter((m) => {
          const text = typeof m.content === "string" ? m.content : typeof m.text === "string" ? m.text : ""
          return text !== "heartbeat" && m.id !== "heartbeat" && m.displayKind !== "heartbeat"
        })
        .map((m) => {
          const text = typeof m.content === "string" ? m.content : typeof m.text === "string" ? m.text : typeof m.content?.question === "string" ? m.content.question : JSON.stringify(m.content ?? "")
          const isQuestion = m.displayKind === "question" || m.kind === "question"
          return {
            id: m.id,
            turnId: m.turnId || resolvedTurnId || "",
            role: m.role,
            kind: (m.displayKind || m.kind || "text") as AgentChatMessage["kind"],
            text,
            question: isQuestion ? (activeQuestion?.question ?? text) : undefined,
            questionId: isQuestion ? (activeQuestion?.questionId ?? m.questionId) : undefined,
            options: isQuestion ? (activeQuestion?.options ?? m.options) : undefined,
          }
        })

      let pendingCompletionMessage = resolvedStatus === "completed"
        ? state.pendingCompletionMessage
        : null
      if (resolvedStatus === "completed") {
        const completionIndex = mappedMessages.findLastIndex((message) => (
          message.turnId === resolvedTurnId
          && message.role === "assistant"
          && message.kind === "text"
        ))
        if (completionIndex >= 0) {
          pendingCompletionMessage = mappedMessages[completionIndex]
          mappedMessages = mappedMessages.filter((_, index) => index !== completionIndex)
        }
      }

      const rawStaged = payload.stagedSnapshot ?? (payload as any).turn?.stagedSnapshot
      const terminalSnapshotMetadata = rawStaged
        ? { version: rawStaged.cloudVersion, digest: rawStaged.digest }
        : (payload.snapshotMetadata ? { version: payload.snapshotMetadata.checkpointVersion ?? payload.snapshotMetadata.baseDraftVersion ?? 1, digest: payload.snapshotMetadata.checkpointDigest ?? payload.snapshotMetadata.baseDraftDigest ?? "" } : null)
      const terminalDocument = rawStaged ? (rawStaged as DocumentSnapshotV2) : null

      const resolvedError = payload.error ?? ((payload as any).turn?.errorCode ? { code: (payload as any).turn.errorCode, message: (payload as any).turn.errorMessage } : null)

      return {
        ...state,
        phase: resolvedStatus,
        activeTurnId: resolvedTurnId,
        messages: mappedMessages.length > 0 ? mappedMessages : state.messages,
        activeQuestion,
        activeCompileRequest,
        activeContinuation,
        pendingCompletionMessage,
        terminalSnapshot: terminalSnapshotMetadata,
        terminalSnapshotMetadata,
        terminalDocument,
        lastEventId: payload.lastEventId ?? state.lastEventId,
        eventSequenceGap: false,
        error: resolvedError ?? null,
        currentActivity: null,
        currentStatusMessage: null,
      }
    }

    default:
      return state
  }
}
