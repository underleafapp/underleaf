import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const warmTypstWorkerMock = vi.fn().mockResolvedValue(undefined)

vi.mock("./worker-client", () => ({ warmTypstWorker: warmTypstWorkerMock }))

import { scheduleTypstWorkerWarmup } from "./worker-warmup"

describe("scheduleTypstWorkerWarmup", () => {
  let requestIdleCallback: ((callback: IdleRequestCallback, options?: IdleRequestOptions) => number) | undefined
  let cancelIdleCallback: ((handle: number) => void) | undefined

  beforeEach(() => {
    vi.clearAllMocks()
    requestIdleCallback = undefined
    cancelIdleCallback = undefined
    Reflect.deleteProperty(window, "requestIdleCallback")
    Reflect.deleteProperty(window, "cancelIdleCallback")
  })

  afterEach(() => {
    Reflect.deleteProperty(window, "requestIdleCallback")
    Reflect.deleteProperty(window, "cancelIdleCallback")
    vi.useRealTimers()
  })

  it("defers worker warm-up until the browser is idle", async () => {
    let idleCallback: IdleRequestCallback | undefined
    requestIdleCallback = vi.fn((callback: IdleRequestCallback) => {
      idleCallback = callback
      return 17
    })
    cancelIdleCallback = vi.fn()
    Object.defineProperty(window, "requestIdleCallback", { value: requestIdleCallback, configurable: true })
    Object.defineProperty(window, "cancelIdleCallback", { value: cancelIdleCallback, configurable: true })

    const dispose = scheduleTypstWorkerWarmup()

    expect(warmTypstWorkerMock).not.toHaveBeenCalled()
    expect(requestIdleCallback).toHaveBeenCalledWith(expect.any(Function), { timeout: 3_000 })

    idleCallback?.({ didTimeout: false, timeRemaining: () => 10 } as IdleDeadline)
    await vi.waitFor(() => expect(warmTypstWorkerMock).toHaveBeenCalledOnce())
    expect(warmTypstWorkerMock).toHaveBeenCalledWith(expect.any(AbortSignal))

    dispose()
    expect(cancelIdleCallback).toHaveBeenCalledWith(17)
  })

  it("uses a delayed timer when idle callbacks are unavailable", async () => {
    vi.useFakeTimers()
    Reflect.deleteProperty(window, "requestIdleCallback")
    Reflect.deleteProperty(window, "cancelIdleCallback")
    const dispose = scheduleTypstWorkerWarmup()

    expect(warmTypstWorkerMock).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_499)
    expect(warmTypstWorkerMock).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await vi.waitFor(() => expect(warmTypstWorkerMock).toHaveBeenCalledOnce())

    dispose()
  })

  it("does not start a cancelled warm-up", async () => {
    let idleCallback: IdleRequestCallback | undefined
    requestIdleCallback = vi.fn((callback: IdleRequestCallback) => {
      idleCallback = callback
      return 23
    })
    Object.defineProperty(window, "requestIdleCallback", { value: requestIdleCallback, configurable: true })

    const dispose = scheduleTypstWorkerWarmup()
    dispose()
    idleCallback?.({ didTimeout: false, timeRemaining: () => 10 } as IdleDeadline)
    await Promise.resolve()

    expect(warmTypstWorkerMock).not.toHaveBeenCalled()
  })
})
