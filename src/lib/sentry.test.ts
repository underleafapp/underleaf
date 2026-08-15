import { describe, it, expect, vi, beforeEach } from "vitest"

const mockScope = {
  setExtras: vi.fn(),
  setFingerprint: vi.fn(),
}

const mockSentry = {
  init: vi.fn(),
  setUser: vi.fn(),
  withScope: vi.fn((cb: any) => cb(mockScope)),
  captureException: vi.fn(),
  browserTracingIntegration: vi.fn(() => ({ name: "browserTracing" })),
  replayIntegration: vi.fn(() => ({ name: "replay" })),
}

vi.mock("@sentry/react", () => mockSentry)

describe("sentry", () => {
  beforeEach(() => {
    vi.resetModules()
    import.meta.env.VITE_SENTRY_DSN = ""
    import.meta.env.VITE_APP_ENV = "development"
    mockSentry.init.mockClear()
    mockSentry.setUser.mockClear()
    mockSentry.withScope.mockClear()
    mockSentry.captureException.mockClear()
    mockScope.setExtras.mockClear()
    mockScope.setFingerprint.mockClear()
  })

  describe("initSentry", () => {
    it("does not initialize when DSN is missing", async () => {
      import.meta.env.VITE_SENTRY_DSN = ""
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
        replaysSessionSampleRate: 0.1,
        replaysOnErrorSampleRate: 1.0,
        integrations: [
          { name: "browserTracing" },
          { name: "replay" },
        ],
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
        replaysOnErrorSampleRate: 1.0,
        integrations: [],
      })
    })
  })

  describe("setSentryUser", () => {
    it("sets user when userId is provided", async () => {
      import.meta.env.VITE_SENTRY_DSN = "https://key@sentry.io/project"
      const { setSentryUser } = await import("./sentry")
      setSentryUser("user-123")
      expect(mockSentry.setUser).toHaveBeenCalledWith({ id: "user-123" })
    })

    it("clears user when userId is null", async () => {
      import.meta.env.VITE_SENTRY_DSN = "https://key@sentry.io/project"
      const { setSentryUser } = await import("./sentry")
      setSentryUser(null)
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
    it("captures exception with context", async () => {
      import.meta.env.VITE_SENTRY_DSN = "https://key@sentry.io/project"
      const { captureSentryException } = await import("./sentry")
      const error = new Error("test error")
      const context = { blockId: "b1", action: "save" }

      captureSentryException(error, context)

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

    it("is no-op when DSN is missing", async () => {
      import.meta.env.VITE_SENTRY_DSN = ""
      const { captureSentryException } = await import("./sentry")
      captureSentryException(new Error("test"))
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
