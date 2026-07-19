import { describe, it, expect, vi } from "vitest"
import { isMac, modDisplay } from "./platform"

describe("isMac", () => {
  it("returns false when navigator is undefined", () => {
    const orig = globalThis.navigator
    ;(globalThis as any).navigator = undefined
    expect(isMac()).toBe(false)
    ;(globalThis as any).navigator = orig
  })

  it("detects Mac platform", () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel")
    expect(isMac()).toBe(true)
  })

  it("detects iPhone", () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("iPhone")
    expect(isMac()).toBe(true)
  })

  it("detects iPad", () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("iPad")
    expect(isMac()).toBe(true)
  })

  it("returns false for non-Mac platforms", () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32")
    expect(isMac()).toBe(false)
  })
})

describe("modDisplay", () => {
  it("returns the shortcut unchanged", () => {
    expect(modDisplay("Ctrl+S")).toBe("Ctrl+S")
    expect(modDisplay("⌘Z")).toBe("⌘Z")
    expect(modDisplay("")).toBe("")
  })
})
