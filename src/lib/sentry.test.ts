import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

let mockEnabled = true
const mockClient = {
  getOptions: vi.fn(() => ({
    get enabled() { return mockEnabled },
    set enabled(value: boolean) { mockEnabled = value },
  })),
}

const mockScope = {
  setExtras: vi.fn(),
  setFingerprint: vi.fn(),
}

const mockSentry = {
  init: vi.fn(),
  setUser: vi.fn(),
  withScope: vi.fn((cb: any) => cb(mockScope)),
  captureException: vi.fn(),
  getClient: vi.fn(() => mockClient),
  browserTracingIntegration: vi.fn(() => ({ name: "browserTracing" })),
  replayIntegration: vi.fn(() => ({ name: "replay" })),
}

vi.mock("@sentry/react", () => mockSentry)

describe("sentry", () => {
  beforeEach(() => {
    vi.resetModules()
    localStorage.clear()
    delete window.__UNDERLEAF_LOCAL__
    delete (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__
    mockEnabled = true
    import.meta.env.VITE_SENTRY_DSN = ""
    import.meta.env.VITE_APP_ENV = "development"
    import.meta.env.VITE_APP_VERSION = ""
    mockSentry.init.mockClear()
    mockSentry.setUser.mockClear()
    mockSentry.withScope.mockClear()
    mockSentry.captureException.mockClear()
    mockSentry.getClient.mockClear()
    mockClient.getOptions.mockClear()
    mockScope.setExtras.mockClear()
    mockScope.setFingerprint.mockClear()
  })

  afterEach(() => {
    delete window.__UNDERLEAF_LOCAL__
    delete (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__
  })

  describe("initSentry", () => {
    it("does not initialize when DSN is missing", async () => {
      import.meta.env.VITE_SENTRY_DSN = ""
      const { initSentry } = await import("./sentry")
      initSentry()
      expect(mockSentry.init).not.toHaveBeenCalled()
    })

    it("does not initialize when analytics are opted out", async () => {
      import.meta.env.VITE_SENTRY_DSN = "https://key@sentry.io/project"
      localStorage.setItem("underleaf:analytics-opt-out", "true")
      const { initSentry } = await import("./sentry")
      initSentry()
      expect(mockSentry.init).not.toHaveBeenCalled()
    })

    it("initializes with production config when APP_ENV is production", async () => {
      import.meta.env.VITE_SENTRY_DSN = "https://key@sentry.io/project"
      import.meta.env.VITE_APP_ENV = "production"
      const { initSentry } = await import("./sentry")
      initSentry()
      expect(mockSentry.init).toHaveBeenCalledWith({
        dsn: "https://key@sentry.io/project",
        environment: "production",
        release: "underleaf@1.0.0",
        tracesSampleRate: 0.1,
        replaysSessionSampleRate: 0,
        replaysOnErrorSampleRate: 0,
        integrations: [
          { name: "browserTracing" },
        ],
        beforeSend: expect.any(Function),
      })
    })

    it("initializes with development config when APP_ENV is development", async () => {
      import.meta.env.VITE_SENTRY_DSN = "https://key@sentry.io/project"
      import.meta.env.VITE_APP_ENV = "development"
      const { initSentry } = await import("./sentry")
      initSentry()
      expect(mockSentry.init).toHaveBeenCalledWith({
        dsn: "https://key@sentry.io/project",
        environment: "development",
        release: "underleaf@1.0.0",
        tracesSampleRate: 1.0,
        replaysSessionSampleRate: 0,
        replaysOnErrorSampleRate: 0,
        integrations: [],
        beforeSend: expect.any(Function),
      })
    })

    it("uses the desktop app version for release when available", async () => {
      import.meta.env.VITE_SENTRY_DSN = "https://key@sentry.io/project"
      window.__UNDERLEAF_LOCAL__ = { apiVersion: 1, telemetry: { installId: "id-1", version: "0.4.5" } }
      const { initSentry } = await import("./sentry")
      initSentry()
      expect(mockSentry.init).toHaveBeenCalledWith(expect.objectContaining({
        release: "underleaf@0.4.5",
      }))
    })

    it("drops events in beforeSend when opted out", async () => {
      import.meta.env.VITE_SENTRY_DSN = "https://key@sentry.io/project"
      const { initSentry } = await import("./sentry")
      initSentry()
      const beforeSend = mockSentry.init.mock.calls[0][0].beforeSend
      const event = { message: "boom" }
      expect(beforeSend(event)).toBe(event)
      localStorage.setItem("underleaf:analytics-opt-out", "true")
      expect(beforeSend(event)).toBeNull()
    })
  })

  describe("syncSentryConsent", () => {
    it("disables the client and clears user on opt-out, then re-enables on opt-in", async () => {
      import.meta.env.VITE_SENTRY_DSN = "https://key@sentry.io/project"
      const { initSentry, syncSentryConsent } = await import("./sentry")
      initSentry()
      expect(mockEnabled).toBe(true)

      localStorage.setItem("underleaf:analytics-opt-out", "true")
      syncSentryConsent()
      expect(mockEnabled).toBe(false)
      expect(mockSentry.setUser).toHaveBeenCalledWith(null)

      localStorage.removeItem("underleaf:analytics-opt-out")
      syncSentryConsent()
      expect(mockEnabled).toBe(true)
      expect(mockSentry.init).toHaveBeenCalledTimes(1)
    })
  })

  describe("setSentryUser", () => {
    it("sets user when userId is provided and opted in", async () => {
      import.meta.env.VITE_SENTRY_DSN = "https://key@sentry.io/project"
      const { setSentryUser } = await import("./sentry")
      setSentryUser("user-123")
      expect(mockSentry.setUser).toHaveBeenCalledWith({ id: "user-123" })
    })

    it("clears user when userId is null or opted out", async () => {
      import.meta.env.VITE_SENTRY_DSN = "https://key@sentry.io/project"
      const { setSentryUser } = await import("./sentry")
      setSentryUser(null)
      expect(mockSentry.setUser).toHaveBeenCalledWith(null)

      mockSentry.setUser.mockClear()
      localStorage.setItem("underleaf:analytics-opt-out", "true")
      setSentryUser("user-123")
      expect(mockSentry.setUser).toHaveBeenCalledWith(null)
    })

    it("is no-op when DSN is missing", async () => {
      import.meta.env.VITE_SENTRY_DSN = ""
      const { setSentryUser } = await import("./sentry")
      setSentryUser("user-123")
      expect(mockSentry.setUser).not.toHaveBeenCalled()
    })
  })

  describe("captureSentryException", () => {
    it("lazily initializes Sentry and captures exception with context", async () => {
      import.meta.env.VITE_SENTRY_DSN = "https://key@sentry.io/project"
      const { captureSentryException } = await import("./sentry")
      const error = new Error("test error")
      const context = { blockId: "b1", action: "save" }

      captureSentryException(error, context)

      expect(mockSentry.init).toHaveBeenCalledTimes(1)
      expect(mockSentry.withScope).toHaveBeenCalled()
      expect(mockSentry.captureException).toHaveBeenCalledWith(error)
    })

    it("captures exception without context", async () => {
      import.meta.env.VITE_SENTRY_DSN = "https://key@sentry.io/project"
      const { captureSentryException } = await import("./sentry")
      const error = new Error("test error")

      captureSentryException(error)

      expect(mockSentry.withScope).toHaveBeenCalled()
      expect(mockSentry.captureException).toHaveBeenCalledWith(error)
    })

    it("sets fingerprint on the scope when provided", async () => {
      import.meta.env.VITE_SENTRY_DSN = "https://key@sentry.io/project"
      const { captureSentryException } = await import("./sentry")
      const error = new Error("test error")
      const fingerprint = ["compile-error", "timeout", "timed out"]

      captureSentryException(error, { context: "compile" }, fingerprint)

      expect(mockScope.setExtras).toHaveBeenCalledWith({ context: "compile" })
      expect(mockScope.setFingerprint).toHaveBeenCalledWith(fingerprint)
      expect(mockSentry.captureException).toHaveBeenCalledWith(error)
    })

    it("does not set fingerprint when omitted", async () => {
      import.meta.env.VITE_SENTRY_DSN = "https://key@sentry.io/project"
      const { captureSentryException } = await import("./sentry")

      captureSentryException(new Error("test error"))

      expect(mockScope.setFingerprint).not.toHaveBeenCalled()
    })

    it("is no-op when DSN is missing or analytics are opted out", async () => {
      import.meta.env.VITE_SENTRY_DSN = ""
      const { captureSentryException } = await import("./sentry")
      captureSentryException(new Error("test"))
      expect(mockSentry.withScope).not.toHaveBeenCalled()

      vi.resetModules()
      import.meta.env.VITE_SENTRY_DSN = "https://key@sentry.io/project"
      localStorage.setItem("underleaf:analytics-opt-out", "true")
      const mod = await import("./sentry")
      mod.captureSentryException(new Error("test"))
      expect(mockSentry.withScope).not.toHaveBeenCalled()
    })
  })

  describe("Sentry export", () => {
    it("exports Sentry object", async () => {
      const { Sentry } = await import("./sentry")
      expect(Sentry).toBeDefined()
      expect(Sentry.init).toBeDefined()
    })
  })
})
