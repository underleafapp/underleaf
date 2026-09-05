import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllTimers()
  vi.useRealTimers()
})

describe("ClientLogger", () => {
  it("logs events with correct level and message", async () => {
    const { logger } = await import("@/lib/client-logger")
    const spy = vi.spyOn(console, "log").mockImplementation(() => {})

    logger.info("test message")

    expect(spy).toHaveBeenCalledWith(expect.stringContaining("[INFO] test message"))
    spy.mockRestore()
  })

  it("logs warn events", async () => {
    const { logger } = await import("@/lib/client-logger")
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {})

    logger.warn("warning message")

    expect(spy).toHaveBeenCalledWith(expect.stringContaining("[WARN] warning message"))
    spy.mockRestore()
  })

  it("logs error events", async () => {
    const { logger } = await import("@/lib/client-logger")
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})

    logger.error("error message")

    expect(spy).toHaveBeenCalledWith(expect.stringContaining("[ERROR] error message"))
    spy.mockRestore()
  })

  it("logs with context", async () => {
    const { logger } = await import("@/lib/client-logger")
    const spy = vi.spyOn(console, "log").mockImplementation(() => {})

    logger.info("msg", { key: "val" })

    expect(spy).toHaveBeenCalledWith(expect.stringContaining('"key"'))
    spy.mockRestore()
  })

  it("is safe to import and use from a Worker without window", async () => {
    vi.resetModules()
    vi.stubGlobal("window", undefined)
    const spy = vi.spyOn(console, "log").mockImplementation(() => {})

    const { logger } = await import("@/lib/client-logger")

    expect(() => logger.debug("worker telemetry")).not.toThrow()
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("worker telemetry"))
    expect(vi.getTimerCount()).toBe(0)
    spy.mockRestore()
  })
})
