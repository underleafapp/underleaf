import { afterEach, describe, expect, it, vi } from "vitest"
import { createTurnControl, type TurnControlSource } from "./turn-control"
import type { TurnSteer } from "./repositories/domain"

const steer = (id: string): TurnSteer => ({
  id,
  sessionId: "session-1",
  targetTurnId: "turn-1",
  clientMessageId: `client-${id}`,
  input: id,
  attachments: [],
  status: "claimed",
  claimedAt: Date.now(),
  createdAt: Date.now(),
  updatedAt: Date.now(),
})

afterEach(() => vi.useRealTimers())

describe("TurnControl", () => {
  it("aborts promptly when cancellation is observed and emits one ordered event", async () => {
    vi.useFakeTimers()
    const source: TurnControlSource = {
      isCancellationRequested: vi.fn().mockResolvedValue(true),
      claimPendingSteers: vi.fn(),
    }
    const control = createTurnControl({ source, pollIntervalMs: 10 })
    control.start()
    await control.pollNow()

    expect(control.signal.aborted).toBe(true)
    expect(control.abortReason).toBe("cancel")
    expect(control.drainEvents()).toEqual([{ type: "cancel", sequence: 1, observedAt: expect.any(Number) }])
    expect(source.claimPendingSteers).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(100)
    expect(source.isCancellationRequested).toHaveBeenCalledTimes(1)
  })

  it("preserves FIFO steering order and disarms polling after steering", async () => {
    vi.useFakeTimers()
    let release!: (value: readonly TurnSteer[]) => void
    const pending = new Promise<readonly TurnSteer[]>((resolve) => { release = resolve })
    const source: TurnControlSource = {
      isCancellationRequested: vi.fn().mockResolvedValue(false),
      claimPendingSteers: vi.fn().mockReturnValue(pending),
    }
    const control = createTurnControl({ source, pollIntervalMs: 10 })
    control.start()
    const firstPoll = control.pollNow()
    const secondPoll = control.pollNow()
    release([steer("first"), steer("second")])
    await Promise.all([firstPoll, secondPoll])

    expect(control.abortReason).toBe("steer")
    expect(control.drainEvents().map((event) => event.type === "steer" ? event.steer.id : event.type)).toEqual(["first", "second"])
    expect(source.claimPendingSteers).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(100)
    expect(source.isCancellationRequested).toHaveBeenCalledTimes(1)
  })

  it("stops its polling timer and does not poll after stop", async () => {
    vi.useFakeTimers()
    const source: TurnControlSource = {
      isCancellationRequested: vi.fn().mockResolvedValue(false),
      claimPendingSteers: vi.fn().mockResolvedValue([]),
    }
    const control = createTurnControl({ source, pollIntervalMs: 20 })
    control.start()
    await control.pollNow()
    control.stop()
    await vi.advanceTimersByTimeAsync(100)
    expect(source.isCancellationRequested).toHaveBeenCalledTimes(1)
  })
})
