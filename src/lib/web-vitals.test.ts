import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"

interface MetricInput {
  value: number
  delta?: number
  id?: string
}

type MetricCallback = (metric: MetricInput) => void

const metricHandlers: Record<string, MetricCallback | undefined> = {}
const beaconSpy = vi.fn((_url: string, _body?: string) => true)

vi.doMock("web-vitals", () => ({
  onCLS: (cb: MetricCallback) => {
    metricHandlers.CLS = cb
  },
  onFCP: (cb: MetricCallback) => {
    metricHandlers.FCP = cb
  },
  onFID: (cb: MetricCallback) => {
    metricHandlers.FID = cb
  },
  onINP: (cb: MetricCallback) => {
    metricHandlers.INP = cb
  },
  onLCP: (cb: MetricCallback) => {
    metricHandlers.LCP = cb
  },
  onTTFB: (cb: MetricCallback) => {
    metricHandlers.TTFB = cb
  },
}))

async function loadReportWebVitals() {
  vi.doMock("@/lib/sentry", () => ({ captureSentryException: vi.fn() }))
  vi.resetModules()
  const { reportWebVitals } = await import("@/lib/web-vitals")
  const { captureSentryException } = await import("@/lib/sentry")
  return { reportWebVitals, captureSentryException }
}

function stubSendBeacon() {
  Object.defineProperty(navigator, "sendBeacon", {
    value: beaconSpy,
    configurable: true,
    writable: true,
  })
  beaconSpy.mockClear()
}

function removeSendBeacon() {
  try {
    delete (navigator as { sendBeacon?: unknown }).sendBeacon
  } catch {
    Object.defineProperty(navigator, "sendBeacon", { value: undefined, configurable: true })
  }
}

function lastBeaconPayload(name: string) {
  const call = [...beaconSpy.mock.calls].reverse().find(([url]) => url === "/api/log-vitals")
  expect(call).toBeDefined()
  const [url, body] = call!
  expect(url).toBe("/api/log-vitals")
  const parsed = JSON.parse(String(body))
  expect(parsed.name).toBe(name)
  return parsed
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({ ok: true } as Response)))
})

afterEach(() => {
  removeSendBeacon()
  vi.unstubAllGlobals()
  for (const key of Object.keys(metricHandlers)) {
    delete metricHandlers[key]
  }
})

describe("reportWebVitals", () => {
  it("registers a handler for every supported metric", async () => {
    const { reportWebVitals } = await loadReportWebVitals()
    await reportWebVitals()
    for (const name of ["CLS", "FCP", "FID", "INP", "LCP", "TTFB"]) {
      expect(typeof metricHandlers[name]).toBe("function")
    }
  })

  it("CLS: good <= 0.1, needs-improvement <= 0.25, poor above", async () => {
    const { reportWebVitals } = await loadReportWebVitals()
    stubSendBeacon()
    await reportWebVitals()
    metricHandlers.CLS!({ value: 0.1 })
    expect(lastBeaconPayload("CLS").rating).toBe("good")
    metricHandlers.CLS!({ value: 0.25 })
    expect(lastBeaconPayload("CLS").rating).toBe("needs-improvement")
    metricHandlers.CLS!({ value: 0.26 })
    expect(lastBeaconPayload("CLS").rating).toBe("poor")
  })

  it("FCP/LCP: good <= 2500, needs-improvement <= 4000, poor above", async () => {
    const { reportWebVitals } = await loadReportWebVitals()
    stubSendBeacon()
    await reportWebVitals()
    for (const name of ["FCP", "LCP"]) {
      metricHandlers[name]!({ value: 2500 })
      expect(lastBeaconPayload(name).rating).toBe("good")
      metricHandlers[name]!({ value: 4000 })
      expect(lastBeaconPayload(name).rating).toBe("needs-improvement")
      metricHandlers[name]!({ value: 4001 })
      expect(lastBeaconPayload(name).rating).toBe("poor")
    }
  })

  it("FID: good <= 100, needs-improvement <= 300, poor above", async () => {
    const { reportWebVitals } = await loadReportWebVitals()
    stubSendBeacon()
    await reportWebVitals()
    metricHandlers.FID!({ value: 100 })
    expect(lastBeaconPayload("FID").rating).toBe("good")
    metricHandlers.FID!({ value: 300 })
    expect(lastBeaconPayload("FID").rating).toBe("needs-improvement")
    metricHandlers.FID!({ value: 301 })
    expect(lastBeaconPayload("FID").rating).toBe("poor")
  })

  it("INP: good <= 200, needs-improvement <= 500, poor above", async () => {
    const { reportWebVitals } = await loadReportWebVitals()
    stubSendBeacon()
    await reportWebVitals()
    metricHandlers.INP!({ value: 200 })
    expect(lastBeaconPayload("INP").rating).toBe("good")
    metricHandlers.INP!({ value: 500 })
    expect(lastBeaconPayload("INP").rating).toBe("needs-improvement")
    metricHandlers.INP!({ value: 501 })
    expect(lastBeaconPayload("INP").rating).toBe("poor")
  })

  it("TTFB: good <= 800, needs-improvement <= 1800, poor above", async () => {
    const { reportWebVitals } = await loadReportWebVitals()
    stubSendBeacon()
    await reportWebVitals()
    metricHandlers.TTFB!({ value: 800 })
    expect(lastBeaconPayload("TTFB").rating).toBe("good")
    metricHandlers.TTFB!({ value: 1800 })
    expect(lastBeaconPayload("TTFB").rating).toBe("needs-improvement")
    metricHandlers.TTFB!({ value: 1801 })
    expect(lastBeaconPayload("TTFB").rating).toBe("poor")
  })

  it("forwards delta, id, url, and userAgent in the beacon payload", async () => {
    const { reportWebVitals } = await loadReportWebVitals()
    stubSendBeacon()
    await reportWebVitals()
    metricHandlers.LCP!({ value: 1234, delta: 500, id: "v1-abc" })
    const payload = lastBeaconPayload("LCP")
    expect(payload.value).toBe(1234)
    expect(payload.delta).toBe(500)
    expect(payload.id).toBe("v1-abc")
    expect(payload.rating).toBe("good")
    expect(payload.url).toBe(window.location.href)
    expect(payload.userAgent).toBe(navigator.userAgent)
  })

  it("falls back to a keepalive fetch when sendBeacon is unavailable", async () => {
    const { reportWebVitals } = await loadReportWebVitals()
    const fetchMock = vi.mocked(globalThis.fetch)
    await reportWebVitals()
    metricHandlers.FCP!({ value: 1000 })
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/log-vitals",
      expect.objectContaining({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: true,
      }),
    )
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body))
    expect(body.name).toBe("FCP")
    expect(body.value).toBe(1000)
    expect(body.rating).toBe("good")
  })

  it("logs a warning and reports to sentry when the fetch beacon fails", async () => {
    const { reportWebVitals, captureSentryException } = await loadReportWebVitals()
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("network down"))))
    await reportWebVitals()
    metricHandlers.FCP!({ value: 1000 })
    await vi.waitFor(() => {
      expect(console.warn).toHaveBeenCalledWith(
        expect.stringContaining("[web-vitals] fetch beacon failed"),
      )
    })
    expect(captureSentryException).toHaveBeenCalledWith(
      expect.any(Error),
      { context: "webVitalsFetch" },
    )
    warnSpy.mockRestore()
  })

  it("coerces a non-Error fetch rejection into a string", async () => {
    const { reportWebVitals, captureSentryException } = await loadReportWebVitals()
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject("network down")))
    await reportWebVitals()
    metricHandlers.FCP!({ value: 1000 })
    await vi.waitFor(() => {
      expect(console.warn).toHaveBeenCalledWith(
        expect.stringContaining("[web-vitals] fetch beacon failed"),
      )
    })
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("network down"))
    expect(captureSentryException).toHaveBeenCalledWith(expect.any(Error), {
      context: "webVitalsFetch",
    })
    warnSpy.mockRestore()
  })

  it("handles a failure to load the web-vitals module gracefully", async () => {
    vi.doMock("web-vitals", () => {
      throw new Error("load failed")
    })
    const { reportWebVitals, captureSentryException } = await loadReportWebVitals()
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    await reportWebVitals()
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining("Failed to load web-vitals"),
    )
    expect(captureSentryException).toHaveBeenCalledWith(expect.any(Error), {
      context: "webVitalsLoad",
    })
    warnSpy.mockRestore()
  })

  it("wraps a non-Error module load failure into an Error", async () => {
    vi.doMock("web-vitals", () => {
      throw "load failed"
    })
    const { reportWebVitals, captureSentryException } = await loadReportWebVitals()
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    await reportWebVitals()
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining("Failed to load web-vitals"),
    )
    expect(captureSentryException).toHaveBeenCalledWith(expect.any(Error), {
      context: "webVitalsLoad",
    })
    warnSpy.mockRestore()
  })
})