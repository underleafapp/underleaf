import { describe, it, expect, vi } from "vitest"
import {
  CORS_PATCH_PLATFORM_CONSTRAINT,
  CORS_PATCH_REMOVAL_GATE,
  isCorsPatchRemovalReady,
  patchApiCors,
  API_HOSTS,
  type SessionPort,
} from "./cors-patch.ts"

function makeSession(): {
  session: SessionPort
  listener: (details: {
    url: string
    responseHeaders?: Record<string, string[]>
    webContents?: { getURL(): string } | null
  }, callback: (response: { responseHeaders?: Record<string, string[]> }) => void) => void
} {
  let listener: ReturnType<typeof makeSession>["listener"]
  const session: SessionPort = {
    onHeadersReceived: (l) => {
      listener = l as ReturnType<typeof makeSession>["listener"]
    },
  }
  return { session, listener: (...args) => listener(...args) }
}

function fire(
  session: ReturnType<typeof makeSession>,
  details: Parameters<ReturnType<typeof makeSession>["listener"]>[0],
): Record<string, string[]> | undefined {
  let result: Record<string, string[]> | undefined
  let called = false
  session.listener(details, (response) => {
    called = true
    result = response.responseHeaders
  })
  if (!called) throw new Error("callback was not invoked")
  return result
}

describe("patchApiCors", () => {
  it("knows the API hosts used in dev and prod", () => {
    expect(API_HOSTS.has("underleaf.xyz")).toBe(true)
    expect(API_HOSTS.has("127.0.0.1:8788")).toBe(true)
    expect(API_HOSTS.has("localhost:8788")).toBe(true)
    expect(API_HOSTS.has("example.com")).toBe(false)
  })

  it("documents the Electron constraint and keeps removal gated on both checks", () => {
    expect(CORS_PATCH_PLATFORM_CONSTRAINT).toContain("Electron defaultSession")
    expect(CORS_PATCH_REMOVAL_GATE.minimumElectronVersion).toBe("43.3.0")
    expect(isCorsPatchRemovalReady({
      upstreamCredentialedCorsVerified: false,
      runningElectronVersion: "99.0.0",
    })).toBe(false)
    expect(isCorsPatchRemovalReady({
      upstreamCredentialedCorsVerified: true,
      runningElectronVersion: "42.9.9",
    })).toBe(false)
    expect(isCorsPatchRemovalReady({
      upstreamCredentialedCorsVerified: true,
      runningElectronVersion: "43.3.0",
    })).toBe(true)
  })

  it("does not register a session patch after the removal gate is verified", () => {
    const s = makeSession()
    patchApiCors(s.session, {
      removalCheck: {
        upstreamCredentialedCorsVerified: true,
        runningElectronVersion: "43.3.0",
      },
    })
    expect(() => s.listener({ url: "https://underleaf.xyz/api/agent" }, () => undefined)).toThrow()
  })

  it("leaves non-API hosts untouched", () => {
    const s = makeSession()
    patchApiCors(s.session)
    const result = fire(s, { url: "https://example.com/api/agent", responseHeaders: { "content-type": ["application/json"] } })
    expect(result).toBeUndefined()
  })

  it("leaves API responses untouched when there is no page URL", () => {
    const s = makeSession()
    patchApiCors(s.session)
    const result = fire(s, { url: "https://underleaf.xyz/api/agent", responseHeaders: { a: ["b"] }, webContents: null })
    expect(result).toBeUndefined()
  })

  it("echoes the app origin with credentials support for API hosts", () => {
    const s = makeSession()
    const onPatched = vi.fn()
    patchApiCors(s.session, { onPatched })
    const result = fire(s, {
      url: "https://underleaf.xyz/api/agent",
      responseHeaders: { "content-type": ["text/event-stream"] },
      webContents: { getURL: () => "https://underleaf.xyz/new?draft=x" },
    })
    expect(result?.["access-control-allow-origin"]).toEqual(["https://underleaf.xyz"])
    expect(result?.["access-control-allow-credentials"]).toEqual(["true"])
    expect(result?.["content-type"]).toEqual(["text/event-stream"])
    expect(onPatched).toHaveBeenCalledWith({ host: "underleaf.xyz", origin: "https://underleaf.xyz" })
  })

  it("echoes a dev origin for API responses", () => {
    const s = makeSession()
    patchApiCors(s.session)
    const result = fire(s, {
      url: "http://127.0.0.1:8788/api/agent",
      responseHeaders: {},
      webContents: { getURL: () => "http://127.0.0.1:5173/new" },
    })
    expect(result?.["access-control-allow-origin"]).toEqual(["http://127.0.0.1:5173"])
  })

  it("handles malformed page URLs without crashing", () => {
    const s = makeSession()
    patchApiCors(s.session)
    const result = fire(s, {
      url: "https://underleaf.xyz/api/agent",
      responseHeaders: {},
      webContents: { getURL: () => "not a url" },
    })
    expect(result).toBeUndefined()
  })

  it("handles missing response headers", () => {
    const s = makeSession()
    patchApiCors(s.session)
    const result = fire(s, {
      url: "https://underleaf.xyz/api/agent",
      webContents: { getURL: () => "https://underleaf.xyz/new" },
    })
    expect(result?.["access-control-allow-origin"]).toEqual(["https://underleaf.xyz"])
  })

  it("does not leak a host header for subdomain API hosts outside the allowlist", () => {
    const s = makeSession()
    patchApiCors(s.session)
    const result = fire(s, {
      url: "https://staging.underleaf.xyz/api/agent",
      responseHeaders: { "content-type": ["application/json"] },
      webContents: { getURL: () => "https://staging.underleaf.xyz/new" },
    })
    expect(result?.["access-control-allow-origin"]).toBeUndefined()
  })

  it("still invokes the callback when webContents.getURL throws", () => {
    const s = makeSession()
    patchApiCors(s.session)
    const result = fire(s, {
      url: "https://underleaf.xyz/api/agent",
      responseHeaders: { "content-type": ["application/json"] },
      webContents: { getURL: () => { throw new Error("teardown") } },
    })
    expect(result).toBeUndefined()
  })

  it("replaces a pre-existing allow-origin header", () => {
    const s = makeSession()
    patchApiCors(s.session)
    const result = fire(s, {
      url: "https://underleaf.xyz/api/agent",
      responseHeaders: { "access-control-allow-origin": ["*"] },
      webContents: { getURL: () => "https://underleaf.xyz/new" },
    })
    expect(result?.["access-control-allow-origin"]).toEqual(["https://underleaf.xyz"])
  })

  it("replaces case-variant CORS headers without touching unrelated headers", () => {
    const s = makeSession()
    patchApiCors(s.session)
    const result = fire(s, {
      url: "https://underleaf.xyz/api/agent",
      responseHeaders: {
        "Access-Control-Allow-Origin": ["*"],
        "Access-Control-Allow-Credentials": ["false"],
        "X-Request-Id": ["request-1"],
      },
      webContents: { getURL: () => "https://underleaf.xyz/new" },
    })
    expect(result?.["Access-Control-Allow-Origin"]).toBeUndefined()
    expect(result?.["Access-Control-Allow-Credentials"]).toBeUndefined()
    expect(result?.["access-control-allow-origin"]).toEqual(["https://underleaf.xyz"])
    expect(result?.["access-control-allow-credentials"]).toEqual(["true"])
    expect(result?.["X-Request-Id"]).toEqual(["request-1"])
  })

  it("handles malformed request urls without crashing", () => {
    const s = makeSession()
    patchApiCors(s.session)
    const result = fire(s, {
      url: "not a url",
      responseHeaders: {},
      webContents: { getURL: () => "https://underleaf.xyz/new" },
    })
    expect(result).toBeUndefined()
  })

  it("does not patch hosts with an explicit port suffix", () => {
    const s = makeSession()
    patchApiCors(s.session)
    const result = fire(s, {
      url: "https://underleaf.xyz:443/api/agent",
      responseHeaders: {},
      webContents: { getURL: () => "https://underleaf.xyz:443/new" },
    })
    expect(result).toBeUndefined()
  })

  it("treats host matching as case-sensitive", () => {
    const s = makeSession()
    patchApiCors(s.session)
    const result = fire(s, {
      url: "https://UNDERLEAF.XYZ/api/agent",
      responseHeaders: {},
      webContents: { getURL: () => "https://UNDERLEAF.XYZ/new" },
    })
    expect(result).toBeUndefined()
  })
})
