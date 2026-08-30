import { describe, expect, it } from "vitest"
import { externalHttpUrl, isTrustedRendererNavigation } from "./navigation"

describe("renderer navigation policy", () => {
  it("allows routes on the trusted dev origin", () => {
    expect(isTrustedRendererNavigation(
      "http://127.0.0.1:5173/compose?draft=1#page",
      "http://127.0.0.1:5173",
    )).toBe(true)
  })

  it("rejects lookalike and external origins", () => {
    expect(isTrustedRendererNavigation("http://127.0.0.1:51730/", "http://127.0.0.1:5173")).toBe(false)
    expect(isTrustedRendererNavigation("https://attacker.invalid/", "http://127.0.0.1:5173")).toBe(false)
  })

  it("only allows the packaged renderer file", () => {
    expect(isTrustedRendererNavigation("file:///Applications/Underleaf/dist/index.html#x", "file:///Applications/Underleaf/dist/index.html")).toBe(true)
    expect(isTrustedRendererNavigation("file:///Applications/Underleaf/dist/other.html", "file:///Applications/Underleaf/dist/index.html")).toBe(false)
  })

  it("filters external browser URLs", () => {
    expect(externalHttpUrl("https://example.com/path")).toBe("https://example.com/path")
    expect(externalHttpUrl("javascript:alert(1)")).toBeNull()
    expect(externalHttpUrl("file:///etc/passwd")).toBeNull()
  })
})
