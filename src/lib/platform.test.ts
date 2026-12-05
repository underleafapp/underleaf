import { describe, it, expect, vi, afterEach } from "vitest"
import { isMac, modDisplay } from "./platform"

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** Bun's global `navigator` is read-only, so tests swap the whole global rather than assign or spy on it. */
function stubPlatform(platform: string) {
  vi.stubGlobal("navigator", { platform })
}

describe("isMac", () => {
  it("returns false when navigator is undefined", () => {
    vi.stubGlobal("navigator", undefined)
    expect(isMac()).toBe(false)
  })

  it("detects Mac platform", () => {
    stubPlatform("MacIntel")
    expect(isMac()).toBe(true)
  })

  it("detects iPhone", () => {
    stubPlatform("iPhone")
    expect(isMac()).toBe(true)
  })

  it("detects iPad", () => {
    stubPlatform("iPad")
    expect(isMac()).toBe(true)
  })

  it("detects iPod", () => {
    stubPlatform("iPod")
    expect(isMac()).toBe(true)
  })

  it("returns false for non-Mac platforms", () => {
    stubPlatform("Win32")
    expect(isMac()).toBe(false)
  })
})

describe("modDisplay", () => {
  it("renders Ctrl-style modifiers on non-Mac platforms", () => {
    stubPlatform("Win32")
    expect(modDisplay("Cmd+S")).toBe("Ctrl+S")
    expect(modDisplay("Cmd+Alt+N")).toBe("Ctrl+Alt+N")
    expect(modDisplay("Cmd+Shift+K")).toBe("Ctrl+Shift+K")
    expect(modDisplay("Cmd+Alt+Y")).toBe("Ctrl+Alt+Y")
    expect(modDisplay("Cmd+Enter")).toBe("Ctrl+⏎")
    expect(modDisplay("Cmd+Shift+Enter")).toBe("Ctrl+Shift+⏎")
    expect(modDisplay("Cmd+/")).toBe("Ctrl+/")
  })

  it("renders symbol modifiers on macOS", () => {
    stubPlatform("MacIntel")
    expect(modDisplay("Cmd+S")).toBe("⌘S")
    expect(modDisplay("Cmd+Alt+N")).toBe("⌥⌘N")
    expect(modDisplay("Cmd+Shift+K")).toBe("⇧⌘K")
    expect(modDisplay("Cmd+Alt+Y")).toBe("⌥⌘Y")
    expect(modDisplay("Cmd+Enter")).toBe("⌘⏎")
    expect(modDisplay("Cmd+Shift+Enter")).toBe("⇧⌘⏎")
    expect(modDisplay("Cmd+/")).toBe("⌘/")
  })

  it("treats Ctrl as the canonical command modifier", () => {
    stubPlatform("Win32")
    expect(modDisplay("Ctrl+K")).toBe("Ctrl+K")

    stubPlatform("MacIntel")
    expect(modDisplay("Ctrl+K")).toBe("⌘K")
  })

  it("deduplicates command aliases and repeated modifiers", () => {
    stubPlatform("Win32")
    expect(modDisplay("Cmd+Ctrl+Shift+Shift+K")).toBe("Ctrl+Shift+K")
  })

  it("canonicalizes modifier order regardless of input order", () => {
    stubPlatform("Win32")
    expect(modDisplay("Shift+Alt+Cmd+K")).toBe("Ctrl+Alt+Shift+K")

    stubPlatform("MacIntel")
    expect(modDisplay("Cmd+Alt+Shift+K")).toBe("⇧⌥⌘K")
  })

  it("renders directional keys with platform-independent glyphs", () => {
    stubPlatform("Win32")
    expect(modDisplay("Cmd+Up")).toBe("Ctrl+↑")
    expect(modDisplay("Alt+Down")).toBe("Alt+↓")
    expect(modDisplay("Shift+Left")).toBe("Shift+←")
    expect(modDisplay("Right")).toBe("→")
  })

  it("normalizes mixed legacy symbols and canonical tokens", () => {
    stubPlatform("Win32")
    expect(modDisplay("⌘⇧K+Alt")).toBe("Ctrl+Alt+Shift+K")

    stubPlatform("MacIntel")
    expect(modDisplay("⌥⌘Y+Shift")).toBe("⇧⌥⌘Y")
  })

  it("renders a bare modifier without a trailing separator", () => {
    stubPlatform("Win32")
    expect(modDisplay("Cmd")).toBe("Ctrl")
    expect(modDisplay("Cmd+Shift")).toBe("Ctrl+Shift")
  })

  it("normalizes legacy symbol strings defensively", () => {
    stubPlatform("Win32")
    expect(modDisplay("⌘Z")).toBe("Ctrl+Z")
    expect(modDisplay("⌘⇧Z")).toBe("Ctrl+Shift+Z")
    expect(modDisplay("⌘K")).toBe("Ctrl+K")
  })

  it("passes through plain keys and empty strings", () => {
    expect(modDisplay("")).toBe("")
    expect(modDisplay("Tab")).toBe("Tab")
    expect(modDisplay("Escape")).toBe("Escape")
    expect(modDisplay("⏎")).toBe("⏎")
    expect(modDisplay("Double-click")).toBe("Double-click")
  })
})
