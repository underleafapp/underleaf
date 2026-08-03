import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe("reportError", () => {
  it("generates a client trace id", async () => {
    const { generateClientTraceId } = await import("@/lib/report-error")
    const id = generateClientTraceId()
    expect(id).toBeTruthy()
    expect(typeof id).toBe("string")
  })

  it("reports an error via logger", async () => {
    const { reportError } = await import("@/lib/report-error")
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})

    reportError(new Error("test error"))

    expect(spy).toHaveBeenCalledWith(
      expect.stringContaining("[ERROR] test error"),
    )
    spy.mockRestore()
  })

  it("handles error with component stack", async () => {
    const { reportError } = await import("@/lib/report-error")
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})

    reportError(new Error("component error"), "at Component")

    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
  })

  it("reports an error with a cause without throwing", async () => {
    const { reportError } = await import("@/lib/report-error")
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})

    reportError(new Error("outer", { cause: new TypeError("inner") }))

    expect(spy).toHaveBeenCalledWith(expect.stringContaining("[ERROR] outer"))
    // The cause survives as a string in the logged context.
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("TypeError: inner"))
    spy.mockRestore()
  })

  it("installs global error handlers without throwing", async () => {
    const { installGlobalErrorHandlers } = await import("@/lib/report-error")

    expect(() => installGlobalErrorHandlers()).not.toThrow()
  })
})
