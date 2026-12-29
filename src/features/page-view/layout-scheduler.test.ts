import { expect, it, vi } from "vitest"
import { RELAYOUT_EVENT, schedulePageLayout } from "./layout-scheduler"

it("restarts a pending layout synchronously for print and cancels future work on cleanup", () => {
  vi.useFakeTimers()
  const reset = vi.fn()
  const pass = vi.fn(() => true)
  const stop = schedulePageLayout(document.createElement("div"), pass, reset)
  try {
    window.dispatchEvent(new CustomEvent(RELAYOUT_EVENT, { detail: { fresh: true } }))
    expect(reset).toHaveBeenCalledBefore(pass)
    expect(pass).toHaveBeenCalledTimes(4)
    pass.mockReturnValue(false)
    vi.advanceTimersByTime(50)
    expect(pass).toHaveBeenCalledTimes(5)
  } finally {
    stop()
    vi.useRealTimers()
  }
  window.dispatchEvent(new Event(RELAYOUT_EVENT))
  expect(pass).toHaveBeenCalledTimes(5)
  expect(reset).toHaveBeenCalledTimes(2)
})
