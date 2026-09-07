import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { AgentQueueTray } from "./agent-queue-tray"
import type { QueuedSubmission, TurnSteer } from "@/types/agent-protocol"

const mockSubmissions: QueuedSubmission[] = [
  {
    id: "sub-1",
    sessionId: "sess-1",
    clientMessageId: "cm-1",
    message: "First prompt",
    position: 0,
    status: "pending",
    createdAt: 1000,
    updatedAt: 1000,
  },
  {
    id: "sub-2",
    sessionId: "sess-1",
    clientMessageId: "cm-2",
    message: "Second prompt",
    position: 1,
    status: "pending",
    createdAt: 2000,
    updatedAt: 2000,
  },
]

describe("AgentQueueTray", () => {
  it("renders nothing when queue is empty, no steers, and not paused", () => {
    const { container } = render(
      <AgentQueueTray
        submissions={[]}
        activeTurnId={null}
        isBusy={false}
        isDrainingPaused={false}
        pauseReason={null}
        lastRemovedItem={null}
        onEdit={vi.fn()}
        onRemove={vi.fn()}
        onRestore={vi.fn()}
        onReorder={vi.fn()}
        onSteerNow={vi.fn()}
        onRunNext={vi.fn()}
        onResumeDraining={vi.fn()}
      />,
    )
    expect(container.firstChild).toBeNull()
  })

  it("renders compact tray with count and expands drawer on click", async () => {
    const user = userEvent.setup()
    render(
      <AgentQueueTray
        submissions={mockSubmissions}
        activeTurnId={null}
        isBusy={false}
        isDrainingPaused={false}
        pauseReason={null}
        lastRemovedItem={null}
        onEdit={vi.fn()}
        onRemove={vi.fn()}
        onRestore={vi.fn()}
        onReorder={vi.fn()}
        onSteerNow={vi.fn()}
        onRunNext={vi.fn()}
        onResumeDraining={vi.fn()}
      />,
    )

    expect(screen.getByText("Queued")).toBeInTheDocument()
    expect(screen.getByText("2")).toBeInTheDocument()

    // Submissions not visible before expansion
    expect(screen.queryByText("First prompt")).not.toBeInTheDocument()

    // Expand
    await user.click(screen.getByRole("button", { name: /Queued/ }))
    expect(screen.getByText("First prompt")).toBeInTheDocument()
    expect(screen.getByText("Second prompt")).toBeInTheDocument()
  })

  it("shows 'Steer now' when activeTurnId is present and calls onSteerNow", async () => {
    const user = userEvent.setup()
    const onSteerNow = vi.fn()
    render(
      <AgentQueueTray
        submissions={mockSubmissions}
        activeTurnId="turn-active-123"
        isBusy={true}
        isDrainingPaused={false}
        pauseReason={null}
        lastRemovedItem={null}
        onEdit={vi.fn()}
        onRemove={vi.fn()}
        onRestore={vi.fn()}
        onReorder={vi.fn()}
        onSteerNow={onSteerNow}
        onRunNext={vi.fn()}
        onResumeDraining={vi.fn()}
      />,
    )

    await user.click(screen.getByRole("button", { name: /Queued/ }))
    const steerButtons = screen.getAllByTitle("Steer active turn with this prompt")
    expect(steerButtons).toHaveLength(2)

    await user.click(steerButtons[0])
    expect(onSteerNow).toHaveBeenCalledWith(mockSubmissions[0])
  })

  it("shows 'Run next' when idle and calls onRunNext", async () => {
    const user = userEvent.setup()
    const onRunNext = vi.fn()
    render(
      <AgentQueueTray
        submissions={mockSubmissions}
        activeTurnId={null}
        isBusy={false}
        isDrainingPaused={false}
        pauseReason={null}
        lastRemovedItem={null}
        onEdit={vi.fn()}
        onRemove={vi.fn()}
        onRestore={vi.fn()}
        onReorder={vi.fn()}
        onSteerNow={vi.fn()}
        onRunNext={onRunNext}
        onResumeDraining={vi.fn()}
      />,
    )

    // Run next button in header
    const headerRunNext = screen.getByRole("button", { name: /Run next/i })
    await user.click(headerRunNext)
    expect(onRunNext).toHaveBeenCalledWith()

    // Expand and click row Run next
    await user.click(screen.getByRole("button", { name: /Queued/ }))
    const rowRunNext = screen.getAllByTitle("Run this prompt now")
    await user.click(rowRunNext[1])
    expect(onRunNext).toHaveBeenCalledWith(mockSubmissions[1].id)
  })

  it("handles reordering via up/down buttons", async () => {
    const user = userEvent.setup()
    const onReorder = vi.fn()
    render(
      <AgentQueueTray
        submissions={mockSubmissions}
        activeTurnId={null}
        isBusy={false}
        isDrainingPaused={false}
        pauseReason={null}
        lastRemovedItem={null}
        onEdit={vi.fn()}
        onRemove={vi.fn()}
        onRestore={vi.fn()}
        onReorder={onReorder}
        onSteerNow={vi.fn()}
        onRunNext={vi.fn()}
        onResumeDraining={vi.fn()}
      />,
    )

    await user.click(screen.getByRole("button", { name: /Queued/ }))
    const downButtons = screen.getAllByTitle("Move down")
    await user.click(downButtons[0])
    expect(onReorder).toHaveBeenCalledWith(["sub-2", "sub-1"])
  })

  it("displays pause banner and resume button when paused after error", async () => {
    const user = userEvent.setup()
    const onResumeDraining = vi.fn()
    render(
      <AgentQueueTray
        submissions={mockSubmissions}
        activeTurnId={null}
        isBusy={false}
        isDrainingPaused={true}
        pauseReason="turn_failed"
        lastRemovedItem={null}
        onEdit={vi.fn()}
        onRemove={vi.fn()}
        onRestore={vi.fn()}
        onReorder={vi.fn()}
        onSteerNow={vi.fn()}
        onRunNext={vi.fn()}
        onResumeDraining={onResumeDraining}
      />,
    )

    expect(screen.getByText("Paused after error")).toBeInTheDocument()
    const resumeBtn = screen.getByRole("button", { name: /Resume/i })
    await user.click(resumeBtn)
    expect(onResumeDraining).toHaveBeenCalled()
  })

  it("shows undo button when item was removed", async () => {
    const user = userEvent.setup()
    const onRestore = vi.fn()
    render(
      <AgentQueueTray
        submissions={mockSubmissions}
        activeTurnId={null}
        isBusy={false}
        isDrainingPaused={false}
        pauseReason={null}
        lastRemovedItem={mockSubmissions[0]}
        onEdit={vi.fn()}
        onRemove={vi.fn()}
        onRestore={onRestore}
        onReorder={vi.fn()}
        onSteerNow={vi.fn()}
        onRunNext={vi.fn()}
        onResumeDraining={vi.fn()}
      />,
    )

    const undoBtn = screen.getByRole("button", { name: /Undo remove/i })
    await user.click(undoBtn)
    expect(onRestore).toHaveBeenCalledWith("sub-1")
  })

  it("shows steering active turn indicator when pending steer exists", () => {
    const pendingSteer: TurnSteer = {
      id: "st-1",
      sessionId: "sess-1",
      targetTurnId: "turn-1",
      clientMessageId: "c-1",
      input: "Steering prompt",
      attachments: [],
      status: "accepted",
      createdAt: 1000,
      updatedAt: 1000,
    }

    render(
      <AgentQueueTray
        submissions={[]}
        pendingSteers={[pendingSteer]}
        activeTurnId="turn-1"
        isBusy={true}
        isDrainingPaused={false}
        pauseReason={null}
        lastRemovedItem={null}
        onEdit={vi.fn()}
        onRemove={vi.fn()}
        onRestore={vi.fn()}
        onReorder={vi.fn()}
        onSteerNow={vi.fn()}
        onRunNext={vi.fn()}
        onResumeDraining={vi.fn()}
      />,
    )

    expect(screen.getByText("Steering active turn…")).toBeInTheDocument()
  })
})
