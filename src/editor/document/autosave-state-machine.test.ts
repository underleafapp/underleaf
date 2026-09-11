import { describe, expect, it } from "vitest"

import {
  autosaveRetryDelay,
  createAutosaveState,
  isAutosaveDirty,
  reduceAutosave,
} from "./autosave-state-machine"

describe("autosave state machine", () => {
  it("keeps an edit made during a save dirty for the next revision", () => {
    let state = createAutosaveState(1, 0)
    state = reduceAutosave(state, { type: "begin", revision: 1 })
    state = reduceAutosave(state, { type: "edit", revision: 2 })
    state = reduceAutosave(state, { type: "succeeded", revision: 1 })

    expect(state.inFlightRevision).toBeNull()
    expect(state.savedRevision).toBe(1)
    expect(state.dirtyRevision).toBe(2)
    expect(state.phase).toBe("scheduled")
    expect(isAutosaveDirty(state)).toBe(true)
  })

  it("records retry backoff and only reopens the save at its deadline", () => {
    let state = createAutosaveState(3, 0)
    state = reduceAutosave(state, { type: "begin", revision: 3 })
    state = reduceAutosave(state, { type: "failed", kind: "retryable", now: 100, message: "offline" })

    expect(state.phase).toBe("retrying")
    expect(state.retryAttempt).toBe(1)
    expect(state.retryAt).toBe(100 + autosaveRetryDelay(0))
    expect(reduceAutosave(state, { type: "retry-due", now: 1_099 }).phase).toBe("retrying")
    expect(reduceAutosave(state, { type: "retry-due", now: 1_100 }).phase).toBe("scheduled")
  })

  it("keeps conflicts terminal until a new explicit save is scheduled", () => {
    let state = createAutosaveState(2, 0)
    state = reduceAutosave(state, { type: "begin", revision: 2 })
    state = reduceAutosave(state, { type: "failed", kind: "conflict", message: "stale" })
    expect(state.phase).toBe("conflict")

    state = reduceAutosave(state, { type: "schedule" })
    expect(state.phase).toBe("scheduled")
    expect(state.error).toBeNull()
  })

  it("turns an offline save into a scheduled save when connectivity returns", () => {
    let state = createAutosaveState(4, 0)
    state = reduceAutosave(state, { type: "begin", revision: 4 })
    state = reduceAutosave(state, { type: "failed", kind: "offline", message: "offline" })
    expect(state.phase).toBe("offline")
    state = reduceAutosave(state, { type: "online" })
    expect(state.phase).toBe("scheduled")
    expect(state.error).toBeNull()
  })

  it("represents unload as a flushing request and discard as clean", () => {
    let state = createAutosaveState(5, 0)
    state = reduceAutosave(state, { type: "schedule", flush: true, keepalive: true })
    expect(state.phase).toBe("flushing")
    expect(state.flushRequested).toBe(true)
    expect(state.pendingKeepalive).toBe(true)

    state = reduceAutosave(state, { type: "discard", revision: 5 })
    expect(state.phase).toBe("clean")
    expect(isAutosaveDirty(state)).toBe(false)
  })
})
