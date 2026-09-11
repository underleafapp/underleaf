import type { TurnSteer } from "./repositories/domain"

export type TurnControlAbortReason = "cancel" | "steer"

export type TurnControlEvent =
  | {
      type: "cancel"
      sequence: number
      observedAt: number
    }
  | {
      type: "steer"
      sequence: number
      observedAt: number
      steer: TurnSteer
    }

export interface TurnControlSource {
  isCancellationRequested: () => Promise<boolean>
  claimPendingSteers: () => Promise<readonly TurnSteer[]>
}

export interface TurnControl {
  readonly signal: AbortSignal
  readonly abortReason: TurnControlAbortReason | null
  start(): void
  stop(): void
  pollNow(): Promise<void>
  drainEvents(): TurnControlEvent[]
  subscribe(listener: (event: TurnControlEvent) => void): () => void
}

export interface CreateTurnControlOptions {
  source: TurnControlSource
  pollIntervalMs?: number
  now?: () => number
  setInterval?: typeof globalThis.setInterval
  clearInterval?: typeof globalThis.clearInterval
}

/**
 * Owns the one polling lifecycle used by a provider call.  The provider only
 * consumes `signal`; the worker can drain the ordered events after the call
 * aborts to decide whether to cancel or apply steering.  A poll already in
 * flight is coalesced so a slow D1 read cannot create overlapping claim races.
 */
export function createTurnControl(options: CreateTurnControlOptions): TurnControl {
  const pollIntervalMs = Math.max(1, Math.floor(options.pollIntervalMs ?? 350))
  const now = options.now ?? (() => Date.now())
  const setTimer = options.setInterval ?? globalThis.setInterval
  const clearTimer = options.clearInterval ?? globalThis.clearInterval
  const controller = new AbortController()
  const events: TurnControlEvent[] = []
  const listeners = new Set<(event: TurnControlEvent) => void>()
  let timer: ReturnType<typeof globalThis.setInterval> | undefined
  let running = false
  let pollInFlight: Promise<void> | null = null
  let abortReason: TurnControlAbortReason | null = null
  let sequence = 0

  const stopTimer = (): void => {
    running = false
    if (timer !== undefined) clearTimer(timer)
    timer = undefined
  }

  const emit = (event: TurnControlEvent): void => {
    events.push(event)
    for (const listener of listeners) listener(event)
  }

  const abort = (reason: TurnControlAbortReason): void => {
    if (abortReason) return
    abortReason = reason
    controller.abort(reason)
    stopTimer()
  }

  const pollNow = async (): Promise<void> => {
    if (!running || abortReason) return
    if (pollInFlight) return pollInFlight

    pollInFlight = (async () => {
      if (await options.source.isCancellationRequested()) {
        emit({ type: "cancel", sequence: ++sequence, observedAt: now() })
        abort("cancel")
        return
      }

      const steers = await options.source.claimPendingSteers()
      if (steers.length === 0) return

      for (const steer of steers) {
        emit({ type: "steer", sequence: ++sequence, observedAt: now(), steer })
      }
      abort("steer")
    })().finally(() => {
      pollInFlight = null
    })

    return pollInFlight
  }

  return {
    signal: controller.signal,
    get abortReason() {
      return abortReason
    },
    start() {
      if (running) return
      running = true
      void pollNow()
      timer = setTimer(() => {
        void pollNow()
      }, pollIntervalMs)
    },
    stop() {
      stopTimer()
    },
    pollNow,
    drainEvents() {
      return events.splice(0, events.length)
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
