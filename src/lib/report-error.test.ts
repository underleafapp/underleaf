import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest"

const sentry = vi.hoisted(() => ({
  captureSentryException: vi.fn<(error: Error, context?: Record<string, unknown>) => void>(),
}))
vi.mock("@/lib/sentry", () => sentry)

/** What reached Sentry, once the deferred import has settled. */
async function sent() {
  await vi.dynamicImportSettled()
  return sentry.captureSentryException.mock.calls.map(([error, context]) => ({
    message: error.message,
    name: error.name === "Error" ? undefined : error.name,
    stack: error.stack,
    cause: context?.cause,
    componentStack: context?.componentStack,
  }))
}

function makeRejectionEvent(reason: unknown) {
  const event = new Event("unhandledrejection")
  Object.defineProperty(event, "reason", { value: reason })
  return event
}

beforeEach(() => {
  sentry.captureSentryException.mockClear()
})

afterEach(() => {
  vi.unstubAllGlobals()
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
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("TypeError: inner"))
    spy.mockRestore()
  })
})

describe("formatCause", () => {
  it("returns undefined for null and undefined causes", async () => {
    const { formatCause } = await import("@/lib/report-error")
    expect(formatCause(undefined)).toBeUndefined()
    expect(formatCause(null)).toBeUndefined()
  })

  it("formats an Error cause as name: message", async () => {
    const { formatCause } = await import("@/lib/report-error")
    expect(formatCause(new TypeError("bad type"))).toBe("TypeError: bad type")
  })

  it("passes string causes through unchanged", async () => {
    const { formatCause } = await import("@/lib/report-error")
    expect(formatCause("plain failure")).toBe("plain failure")
  })

  it("serializes object causes to JSON", async () => {
    const { formatCause } = await import("@/lib/report-error")
    expect(formatCause({ code: 42, reason: "boom" })).toBe('{"code":42,"reason":"boom"}')
  })

  it("stringifies non-serializable causes without throwing", async () => {
    const { formatCause } = await import("@/lib/report-error")
    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic
    expect(formatCause(cyclic)).toBe(String(cyclic))
  })

  it("returns undefined when JSON.stringify yields no value", async () => {
    const { formatCause } = await import("@/lib/report-error")
    expect(formatCause(() => {})).toBeUndefined()
    expect(formatCause(Symbol("s"))).toBeUndefined()
  })
})

describe("error transport", () => {
  it("sends the error to Sentry with its component stack", async () => {
    const { reportError } = await import("@/lib/report-error")
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    const err = new Error("reported")
    err.name = "ReportedError"
    reportError(err, "at <Component>")

    const reports = await sent()
    expect(reports).toHaveLength(1)
    expect(reports[0]).toMatchObject({ message: "reported", name: "ReportedError", componentStack: "at <Component>" })
    consoleSpy.mockRestore()
  })

  it("makes no network request", async () => {
    const { reportError } = await import("@/lib/report-error")
    const fetchMock = vi.fn()
    const beacon = vi.fn(() => true)
    vi.stubGlobal("fetch", fetchMock)
    Object.defineProperty(navigator, "sendBeacon", { value: beacon, configurable: true, writable: true })
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    reportError(new Error("local only"))
    await sent()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(beacon).not.toHaveBeenCalled()
    Object.defineProperty(navigator, "sendBeacon", { value: undefined, configurable: true, writable: true })
    consoleSpy.mockRestore()
  })

  it("does not report to Sentry when analytics are opted out", async () => {
    localStorage.setItem("underleaf:analytics-opt-out", "true")
    const { reportError } = await import("@/lib/report-error")
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    reportError(new Error("opted out"))

    expect(await sent()).toHaveLength(0)
    localStorage.removeItem("underleaf:analytics-opt-out")
    consoleSpy.mockRestore()
  })

  it("falls back to String(error) when the error message is empty", async () => {
    const { reportError } = await import("@/lib/report-error")
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    reportError(new Error(""))

    expect((await sent())[0].message).toBe("Error")
    consoleSpy.mockRestore()
  })
})

describe("benign error filtering", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("isBenignBrowserError flags ResizeObserver loop messages", async () => {
    const { isBenignBrowserError } = await import("@/lib/report-error")
    expect(isBenignBrowserError("ResizeObserver loop completed with undelivered notifications.")).toBe(true)
    expect(isBenignBrowserError("ResizeObserver loop completed with undelivered notifications")).toBe(true)
    expect(isBenignBrowserError("ResizeObserver loop limit exceeded")).toBe(true)
    expect(isBenignBrowserError("  ResizeObserver loop limit exceeded.  ")).toBe(true)
  })

  it("isBenignBrowserError flags chrome and moz extension stacks", async () => {
    const { isBenignBrowserError } = await import("@/lib/report-error")
    expect(isBenignBrowserError("Cannot read properties of undefined", "    at F (chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/executors/200.js:1:761)")).toBe(true)
    expect(isBenignBrowserError("nope", "    at foo (moz-extension://abc/script.js:1:1)")).toBe(true)
    expect(isBenignBrowserError("nope", "TypeError: nope\nfoo@chrome-extension://abc/script.js:1:1")).toBe(true)
  })

  it("isBenignBrowserError keeps real errors", async () => {
    const { isBenignBrowserError } = await import("@/lib/report-error")
    expect(isBenignBrowserError("window boom", "    at app.js:1:1")).toBe(false)
    expect(isBenignBrowserError("")).toBe(false)
    expect(isBenignBrowserError("ResizeObserver loop limit exceeded is not the whole story", "    at app.js:1:1")).toBe(false)
  })

  it("isBenignBrowserError keeps errors whose stack only contains an extension frame later on", async () => {
    const { isBenignBrowserError } = await import("@/lib/report-error")
    const stack = [
      "TypeError: window boom",
      "    at handleClick (app.js:12:3)",
      "    at chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/injected.js:4:1",
    ].join("\n")
    expect(isBenignBrowserError("window boom", stack)).toBe(false)
  })

  it("skips reporting ResizeObserver loop errors", async () => {
    const { reportError } = await import("@/lib/report-error")
    reportError(new Error("ResizeObserver loop completed with undelivered notifications."))
    expect(await sent()).toHaveLength(0)
  })

  it("still reports an app error that embeds a benign message", async () => {
    const { reportError } = await import("@/lib/report-error")
    reportError(new Error("Compile crashed: ResizeObserver loop limit exceeded while rendering"))
    const reports = await sent()
    expect(reports).toHaveLength(1)
    const payload = reports[0]
    expect(payload.message).toContain("ResizeObserver loop limit exceeded")
  })

  it("skips reporting chrome extension errors", async () => {
    const { reportError } = await import("@/lib/report-error")
    const err = new Error("Cannot read properties of undefined (reading 'M_ID')")
    err.stack = "TypeError: Cannot read properties of undefined (reading 'M_ID')\n    at F (chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/executors/200.js:1:761)"

    reportError(err)

    expect(await sent()).toHaveLength(0)
  })

  it("reports an app error whose stack mentions an extension frame further down", async () => {
    const { reportError } = await import("@/lib/report-error")
    const err = new Error("app boom")
    err.stack = [
      "Error: app boom",
      "    at handler (app.js:12:3)",
      "    at chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/injected.js:4:1",
    ].join("\n")

    reportError(err)

    expect(await sent()).toHaveLength(1)
  })
})

describe("installGlobalErrorHandlers", () => {
  beforeAll(() => {
    expect(() => import("@/lib/report-error").then((m) => m.installGlobalErrorHandlers())).not.toThrow()
  })

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("reports window error events with an error object", async () => {
    const err = new Error("window boom")
    err.name = "WindowError"
    const event = new ErrorEvent("error", { message: "window boom" })
    Object.defineProperty(event, "error", { value: err })
    window.dispatchEvent(event)

    const reports = await sent()
    expect(reports).toHaveLength(1)
    const payload = reports[0]
    expect(payload.message).toBe("window boom")
    expect(payload.name).toBe("WindowError")
    expect(payload.stack).toBe(err.stack)
  })

  it("reports window error events without an error object", async () => {
    window.dispatchEvent(new ErrorEvent("error", { message: "plain message" }))

    const payload = (await sent())[0]
    expect(payload.message).toBe("plain message")
    expect(payload.name).toBeUndefined()
    expect(payload.cause).toBeUndefined()
  })

  it("falls back to 'Script error' when the error event has no message", async () => {
    window.dispatchEvent(new ErrorEvent("error", { message: "" }))

    const payload = (await sent())[0]
    expect(payload.message).toBe("Script error")
  })

  it("reports unhandled promise rejections with an Error reason", async () => {
    const reason = new TypeError("promise boom")
    window.dispatchEvent(makeRejectionEvent(reason))

    const payload = (await sent())[0]
    expect(payload.message).toBe("promise boom")
    expect(payload.name).toBe("TypeError")
    expect(payload.stack).toBe(reason.stack)
  })

  it("falls back to a generic message when the rejection has no reason", async () => {
    window.dispatchEvent(makeRejectionEvent(undefined))

    const payload = (await sent())[0]
    expect(payload.message).toBe("Unhandled rejection")
    expect(payload.cause).toBeUndefined()
  })

  it("reports string rejections via toString", async () => {
    window.dispatchEvent(makeRejectionEvent("string reason"))

    const payload = (await sent())[0]
    expect(payload.message).toBe("string reason")
  })

  it("serializes the rejection cause when present", async () => {
    window.dispatchEvent(
      makeRejectionEvent({
        message: "wrapped",
        name: "WrapperError",
        cause: new TypeError("inner"),
      }),
    )

    const payload = (await sent())[0]
    expect(payload.message).toBe("wrapped")
    expect(payload.name).toBe("WrapperError")
    expect(payload.cause).toBe("TypeError: inner")
  })

  it("skips installing listeners when window is undefined", async () => {
    vi.stubGlobal("window", undefined)
    const { installGlobalErrorHandlers } = await import("@/lib/report-error")
    expect(() => installGlobalErrorHandlers()).not.toThrow()
    vi.unstubAllGlobals()
  })
})