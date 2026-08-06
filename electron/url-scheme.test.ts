import { describe, it, expect } from "vitest"
import { parseDeepLink } from "./url-scheme.ts"

describe("parseDeepLink", () => {
  it("parses underleaf://new", () => {
    expect(parseDeepLink("underleaf://new")).toEqual({ kind: "new" })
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
})
