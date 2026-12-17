import { describe, expect, it } from "vitest"
import { linkDestination } from "./link-destination"

describe("link destination", () => {
  it("shows plain addresses as they are", () => {
    expect(linkDestination("https://example.com/docs")).toEqual({ shown: "https://example.com/docs" })
  })
  it("names look-alike international hosts by their real form", () => {
    const found = linkDestination("https://exаmple.com/")!
    expect(found.shown).toMatch(/^https:\/\/xn--/)
    expect(found.warning).toContain("international")
  })
  it("drops and warns about a user name in the address", () => {
    const found = linkDestination("https://bank.com:secret@evil.example/login")!
    expect(found.shown).toBe("https://evil.example/login")
    expect(found.warning).toContain("evil.example")
  })
})
