import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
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

const scopedSkillMessage = [
  "Edit only the selected block with stable ID: block-1.",
  "Keep every other document block unchanged.",
  "",
  "User request:",
  "[Skill: improve-document]",
  "",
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

function chooseSkill(skillId: string) {
  fireEvent.change(screen.getByRole("combobox", { name: "Built-in skill" }), {
    target: { value: skillId },
  })
}

describe("AgentChatView skill composer integration", () => {
  it("prefixes the request sent to the runtime and clears the choice after acceptance", async () => {
    const { startTurn } = renderComposer()
    chooseSkill("academic-report")

    fireEvent.click(screen.getByRole("button", { name: "Send request" }))

    await waitFor(() => expect(startTurn).toHaveBeenCalledWith(
      "[Skill: academic-report]\n\nOriginal request",
      undefined,
    ))
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Built-in skill" })).toHaveValue(""))
  })

  it("scopes queued requests around the skill marker and retains the choice when enqueue rejects", async () => {
    const { enqueue } = renderComposer()
    enqueue.mockResolvedValue({ ok: false, error: "queue unavailable" })
    chooseSkill("improve-document")

    fireEvent.click(screen.getByRole("button", { name: "Queue request" }))

    await waitFor(() => expect(enqueue).toHaveBeenCalledWith(scopedSkillMessage, [], "gpt-5.4-mini", "medium"))
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Built-in skill" })).toHaveValue("improve-document"))
  })

  it("scopes a steering request with its skill marker and clears after successful steering", async () => {
    const { steerActiveTurn } = renderComposer()
    chooseSkill("improve-document")

    fireEvent.click(screen.getByRole("button", { name: "Steer request" }))

    await waitFor(() => expect(steerActiveTurn).toHaveBeenCalledWith(scopedSkillMessage, []))
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Built-in skill" })).toHaveValue(""))
  })

  it("queues the same scoped skill request when steering reports a terminal turn", async () => {
    const { enqueue, steerActiveTurn } = renderComposer()
    steerActiveTurn.mockResolvedValue({ ok: false, rejectionReason: "TURN_ALREADY_TERMINAL" })
    chooseSkill("improve-document")

    fireEvent.click(screen.getByRole("button", { name: "Steer request" }))

    await waitFor(() => expect(steerActiveTurn).toHaveBeenCalledWith(scopedSkillMessage, []))
    await waitFor(() => expect(enqueue).toHaveBeenCalledWith(scopedSkillMessage, [], "gpt-5.4-mini", "medium"))
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Built-in skill" })).toHaveValue(""))
  })

  it("preserves a newer selection made while an accepted request is pending", async () => {
    let resolveTurn!: (accepted: boolean) => void
    const pendingTurn = new Promise<boolean>((resolve) => { resolveTurn = resolve })
    const startTurn = vi.fn<AgentRuntimeResult["startTurn"]>(() => pendingTurn)
    renderComposer(startTurn)
    chooseSkill("academic-report")

    fireEvent.click(screen.getByRole("button", { name: "Send request" }))
    expect(startTurn).toHaveBeenCalledWith("[Skill: academic-report]\n\nOriginal request", undefined)
    chooseSkill("improve-document")

    await act(async () => { resolveTurn(true); await pendingTurn })

    expect(screen.getByRole("combobox", { name: "Built-in skill" })).toHaveValue("improve-document")
  })
})
