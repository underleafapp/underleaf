import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest"

const beacon = vi.fn<(...args: [string, string?]) => boolean>(() => true)

function stubSendBeacon() {
  Object.defineProperty(navigator, "sendBeacon", {
    value: beacon,
    configurable: true,
    writable: true,
  })
  beacon.mockClear()
}

function removeSendBeacon() {
  try {
    delete (navigator as { sendBeacon?: unknown }).sendBeacon
  } catch {
    Object.defineProperty(navigator, "sendBeacon", { value: undefined, configurable: true })
  }
}

function makeRejectionEvent(reason: unknown) {
  const event = new Event("unhandledrejection")
  Object.defineProperty(event, "reason", { value: reason })
  return event
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  removeSendBeacon()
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
  it("beacons the payload when sendBeacon is available", async () => {
    const { reportError } = await import("@/lib/report-error")
    stubSendBeacon()
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    const err = new Error("beaconed")
    err.name = "BeaconError"
    reportError(err, "at <Component>")

    expect(beacon).toHaveBeenCalledTimes(1)
    const [url, body] = beacon.mock.calls[0] as [string, string]
    expect(url).toBe("/api/log-error")
    const payload = JSON.parse(body)
    expect(payload.message).toBe("beaconed")
    expect(payload.name).toBe("BeaconError")
    expect(payload.componentStack).toBe("at <Component>")
    expect(payload.url).toBe(window.location.href)
    expect(payload.userAgent).toBe(navigator.userAgent)
    expect(typeof payload.timestamp).toBe("number")
    consoleSpy.mockRestore()
  })

  it("falls back to a keepalive fetch when sendBeacon is unavailable", async () => {
    const { reportError } = await import("@/lib/report-error")
    const fetchMock = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal("fetch", fetchMock)
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    reportError(new Error("fetched"))

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/log-error",
      expect.objectContaining({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: true,
      }),
    )
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body))
    expect(body.message).toBe("fetched")
    consoleSpy.mockRestore()
    vi.unstubAllGlobals()
  })

  it("logs a DEV warning when the fetch fallback fails", async () => {
    const { reportError } = await import("@/lib/report-error")
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("network down"))))
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    reportError(new Error("dropped"))
    await Promise.resolve()
    await Promise.resolve()

    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("[reportError] fetch failed"),
    )
    warnSpy.mockRestore()
    consoleSpy.mockRestore()
    vi.unstubAllGlobals()
  })

  it("falls back to String(error) when the error message is empty", async () => {
    const { reportError } = await import("@/lib/report-error")
    stubSendBeacon()
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    reportError(new Error(""))

    const payload = JSON.parse(String(beacon.mock.calls[0][1]))
    expect(payload.message).toBe("Error")
    consoleSpy.mockRestore()
  })
})

describe("installGlobalErrorHandlers", () => {
  beforeAll(() => {
    expect(() => import("@/lib/report-error").then((m) => m.installGlobalErrorHandlers())).not.toThrow()
  })

  beforeEach(() => {
    stubSendBeacon()
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    return consoleSpy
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

    expect(beacon).toHaveBeenCalledTimes(1)
    const payload = JSON.parse(String(beacon.mock.calls[0][1]))
    expect(payload.message).toBe("window boom")
    expect(payload.name).toBe("WindowError")
    expect(payload.stack).toBe(err.stack)
  })

  it("reports window error events without an error object", () => {
    window.dispatchEvent(new ErrorEvent("error", { message: "plain message" }))

    const payload = JSON.parse(String(beacon.mock.calls[0][1]))
    expect(payload.message).toBe("plain message")
    expect(payload.name).toBeUndefined()
    expect(payload.stack).toBeUndefined()
    expect(payload.cause).toBeUndefined()
  })

  it("falls back to 'Script error' when the error event has no message", () => {
    window.dispatchEvent(new ErrorEvent("error", { message: "" }))

    const payload = JSON.parse(String(beacon.mock.calls[0][1]))
    expect(payload.message).toBe("Script error")
  })

  it("reports unhandled promise rejections with an Error reason", () => {
    const reason = new TypeError("promise boom")
    window.dispatchEvent(makeRejectionEvent(reason))

    const payload = JSON.parse(String(beacon.mock.calls[0][1]))
    expect(payload.message).toBe("promise boom")
    expect(payload.name).toBe("TypeError")
    expect(payload.stack).toBe(reason.stack)
  })

  it("falls back to a generic message when the rejection has no reason", () => {
    window.dispatchEvent(makeRejectionEvent(undefined))

    const payload = JSON.parse(String(beacon.mock.calls[0][1]))
    expect(payload.message).toBe("Unhandled rejection")
    expect(payload.cause).toBeUndefined()
  })

  it("reports string rejections via toString", () => {
    window.dispatchEvent(makeRejectionEvent("string reason"))

    const payload = JSON.parse(String(beacon.mock.calls[0][1]))
    expect(payload.message).toBe("string reason")
  })

  it("serializes the rejection cause when present", () => {
    window.dispatchEvent(
      makeRejectionEvent({
        message: "wrapped",
        name: "WrapperError",
        cause: new TypeError("inner"),
      }),
    )

    const payload = JSON.parse(String(beacon.mock.calls[0][1]))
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