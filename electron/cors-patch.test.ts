import { describe, it, expect } from "vitest"
import { patchApiCors, API_HOSTS, type SessionPort } from "./cors-patch.ts"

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
    patchApiCors(s.session)
    const result = fire(s, {
      url: "https://underleaf.xyz/api/agent",
      responseHeaders: { "content-type": ["text/event-stream"] },
      webContents: { getURL: () => "https://underleaf.xyz/new?draft=x" },
    })
    expect(result?.["access-control-allow-origin"]).toEqual(["https://underleaf.xyz"])
    expect(result?.["access-control-allow-credentials"]).toEqual(["true"])
    expect(result?.["content-type"]).toEqual(["text/event-stream"])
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
