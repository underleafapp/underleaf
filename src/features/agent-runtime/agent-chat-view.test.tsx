import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { describe, expect, it, vi, type Mock } from "vitest"
import type { InputAttachment } from "@/components/chat-input"
import type { AgentRuntimeResult } from "./runtime-types"
import type { UseAgentQueueReturn } from "@/hooks/use-agent-queue"
import { AgentChatView } from "./agent-chat-view"

type ComposerHandlers = {
  onSend: (text: string, attachments?: InputAttachment[]) => Promise<boolean>
  onQueue?: (text: string, attachments?: InputAttachment[]) => Promise<boolean>
  onSteer?: (text: string, attachments?: InputAttachment[]) => Promise<boolean>
}

vi.mock("@/components/chat-input", () => ({
  ChatInput: ({ onSend, onQueue, onSteer }: ComposerHandlers) => (
    <div>
      <button type="button" onClick={() => { void onSend("Original request") }}>Send request</button>
      {onQueue && <button type="button" onClick={() => { void onQueue("Original request") }}>Queue request</button>}
      {onSteer && <button type="button" onClick={() => { void onSteer("Original request") }}>Steer request</button>}
    </div>
  ),
}))

vi.mock("@/components/agent-queue-tray", () => ({ AgentQueueTray: () => null }))
vi.mock("@/components/sign-in-dialog", () => ({ SignInDialog: () => null }))
vi.mock("sonner", () => ({ toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() } }))

const scopedMessage = [
  "Edit only the selected block with stable ID: block-1.",
  "Keep every other document block unchanged.",
  "",
  "User request:",
  "Original request",
].join("\n")

function createRuntime(startTurn: Mock<AgentRuntimeResult["startTurn"]> = vi.fn<AgentRuntimeResult["startTurn"]>(async () => true)) {
  const runtime = {
    state: {
      phase: "idle",
      activeTurnId: null,
      messages: [],
      currentActivity: null,
      currentStatusMessage: null,
      activeContinuation: null,
      error: null,
    },
    sessionId: null,
    authOpen: false,
    setAuthOpen: vi.fn(),
    selectedModelPreference: "gpt-5.4-mini",
    setSelectedModelPreference: vi.fn(),
    compileRetryNeeded: false,
    conflictState: null,
    startTurn,
    startQueuedTurn: vi.fn(async () => true),
    answerQuestion: vi.fn(),
    continueTurn: vi.fn(),
    cancelTurn: vi.fn(async () => {}),
    handleInsertAttachment: vi.fn(),
    handleApplyConflict: vi.fn(async () => {}),
    handleDiscardConflict: vi.fn(async () => {}),
    retryTurn: vi.fn(),
    requireAuth: vi.fn(),
    serverConfirmedSessionRef: { current: false },
  } as unknown as AgentRuntimeResult
  return { runtime, startTurn }
}

function createQueue() {
  const enqueue = vi.fn<UseAgentQueueReturn["enqueue"]>(async () => ({ ok: true }))
  const steerActiveTurn = vi.fn<UseAgentQueueReturn["steerActiveTurn"]>(async () => ({ ok: true }))
  const queue = {
    submissions: [],
    queueRevision: 0,
    isLoading: false,
    isPromoting: false,
    isDrainingPaused: false,
    pauseReason: null,
    lastFollowUpMode: "queue",
    pendingSteers: [],
    lastRemovedItem: null,
    fetchQueue: vi.fn(async () => {}),
    enqueue,
    editSubmission: vi.fn(async () => true),
    removeSubmission: vi.fn(async () => true),
    restoreSubmission: vi.fn(async () => true),
    reorderSubmissions: vi.fn(async () => true),
    steerActiveTurn,
    setLastFollowUpMode: vi.fn(),
    promoteNext: vi.fn(async () => true),
    resumeDraining: vi.fn(),
    markSteerApplied: vi.fn(),
  } as unknown as UseAgentQueueReturn
  return { queue, enqueue, steerActiveTurn }
}

function renderComposer(startTurn?: Mock<AgentRuntimeResult["startTurn"]>) {
  const runtimeParts = createRuntime(startTurn)
  const queueParts = createQueue()
  render(
    <AgentChatView
      runtime={runtimeParts.runtime}
      queue={queueParts.queue}
      user={{ plan: "premium" }}
      reasoningEffort="medium"
      hideTrigger
      embedded
      initialPrompt={{ id: "selection", blockIds: ["block-1"] }}
    />,
  )
  return { ...runtimeParts, ...queueParts }
}

describe("AgentChatView request routing", () => {
  it("sends the original request without a built-in skill selector", async () => {
    const { startTurn } = renderComposer()
    expect(screen.queryByRole("combobox", { name: "Built-in skill" })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Send request" }))
    await waitFor(() => expect(startTurn).toHaveBeenCalledWith("Original request"))
  })

  it("preserves selected-block scope when queueing", async () => {
    const { enqueue } = renderComposer()
    fireEvent.click(screen.getByRole("button", { name: "Queue request" }))
    await waitFor(() => expect(enqueue).toHaveBeenCalledWith(scopedMessage, [], "gpt-5.4-mini", "medium"))
  })

  it("preserves selected-block scope when steering", async () => {
    const { steerActiveTurn } = renderComposer()
    fireEvent.click(screen.getByRole("button", { name: "Steer request" }))
    await waitFor(() => expect(steerActiveTurn).toHaveBeenCalledWith(scopedMessage, []))
  })

  it("queues the same scoped request if the active turn has finished", async () => {
    const { enqueue, steerActiveTurn } = renderComposer()
    steerActiveTurn.mockResolvedValue({ ok: false, rejectionReason: "TURN_ALREADY_TERMINAL" })
    fireEvent.click(screen.getByRole("button", { name: "Steer request" }))
    await waitFor(() => expect(steerActiveTurn).toHaveBeenCalledWith(scopedMessage, []))
    await waitFor(() => expect(enqueue).toHaveBeenCalledWith(scopedMessage, [], "gpt-5.4-mini", "medium"))
  })
})
