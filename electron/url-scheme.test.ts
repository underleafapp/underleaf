import { describe, it, expect } from "vitest"
import { parseDeepLink } from "./url-scheme.ts"

describe("parseDeepLink", () => {
  it("parses underleaf://new", () => {
    expect(parseDeepLink("underleaf://new")).toEqual({ kind: "new" })
  })

  it("parses a validated desktop auth callback", () => {
    const code = "a".repeat(43)
    const state = "b".repeat(43)
    expect(parseDeepLink(`underleaf://auth?code=${code}&state=${state}`)).toEqual({ kind: "auth", code, state })
  })

  it("rejects malformed desktop auth callbacks", () => {
    expect(parseDeepLink("underleaf://auth?code=too-short&state=bad")).toBeNull()
    expect(parseDeepLink(`underleaf://auth?code=${"a".repeat(43)}&state=${"+".repeat(43)}`)).toBeNull()
  })

  it("parses underleaf://open with an encoded path", () => {
    const path = encodeURIComponent("/Users/x/Documents/Underleaf/My Doc.underleaf")
    expect(parseDeepLink(`underleaf://open?path=${path}`)).toEqual({
      kind: "open",
      path: "/Users/x/Documents/Underleaf/My Doc.underleaf",
    })
  })

  it("accepts extra query params after path", () => {
    const path = encodeURIComponent("/a.underleaf")
    expect(parseDeepLink(`underleaf://open?path=${path}&utm=1`)).toEqual({ kind: "open", path: "/a.underleaf" })
  })

  it("rejects non-underleaf protocols", () => {
    expect(parseDeepLink("https://underleaf.xyz/new")).toBeNull()
    expect(parseDeepLink("file:///tmp/x.underleaf")).toBeNull()
  })

  it("rejects unknown hosts", () => {
    expect(parseDeepLink("underleaf://delete?path=/x.underleaf")).toBeNull()
    expect(parseDeepLink("underleaf://")).toBeNull()
  })

  it("rejects open links without a path", () => {
    expect(parseDeepLink("underleaf://open")).toBeNull()
    expect(parseDeepLink("underleaf://open?path=")).toBeNull()
  })

  it("rejects malformed urls and non-strings", () => {
    expect(parseDeepLink("not a url")).toBeNull()
    expect(parseDeepLink("")).toBeNull()
    expect(parseDeepLink(42)).toBeNull()
    expect(parseDeepLink(null)).toBeNull()
    expect(parseDeepLink(undefined)).toBeNull()
  })

  it("accepts case variants and trailing slashes", () => {
    expect(parseDeepLink("UNDERLEAF://new")).toEqual({ kind: "new" })
    expect(parseDeepLink("underleaf://new/")).toEqual({ kind: "new" })
    expect(parseDeepLink("underleaf://open/?path=%2Fx.underleaf")).toEqual({
      kind: "open",
      path: "/x.underleaf",
    })
  })

  it("rejects uppercase hosts (non-special schemes keep host case)", () => {
    expect(parseDeepLink("underleaf://NEW")).toBeNull()
    expect(parseDeepLink("underleaf://OPEN?path=%2Fx")).toBeNull()
  })

  it("decodes + as a space in the path", () => {
    expect(parseDeepLink("underleaf://open?path=%2FUsers%2Fx%2FMy+Doc.underleaf")).toEqual({
      kind: "open",
      path: "/Users/x/My Doc.underleaf",
    })
  })

  it("rejects hosts that spoof open/new via userinfo", () => {
    expect(parseDeepLink("underleaf://open@evil.com")).toBeNull()
    expect(parseDeepLink("underleaf://new@evil.com")).toBeNull()
    expect(parseDeepLink("underleaf://evil.com/open")).toBeNull()
  })

  it("rejects empty hosts and path-only urls", () => {
    expect(parseDeepLink("underleaf:///open")).toBeNull()
    expect(parseDeepLink("underleaf:///new")).toBeNull()
    expect(parseDeepLink("underleaf:/open")).toBeNull()
  })

  it("ignores fragments and extra params on new links", () => {
    expect(parseDeepLink("underleaf://new?utm=1")).toEqual({ kind: "new" })
    expect(parseDeepLink("underleaf://new#section")).toEqual({ kind: "new" })
  })

  it("keeps query params inside the path when double-encoded", () => {
    const encoded = encodeURIComponent("/x.underleaf?y=1")
    expect(parseDeepLink(`underleaf://open?path=${encoded}`)).toEqual({
      kind: "open",
      path: "/x.underleaf?y=1",
    })
  })

  it("rejects paths that are only whitespace", () => {
    expect(parseDeepLink("underleaf://open?path=%20%20")).toBeNull()
    expect(parseDeepLink("underleaf://open?path=")).toBeNull()
  })
})
