import { describe, it, expect, vi, afterEach } from "vitest"
import { isMac, modDisplay } from "./platform"

afterEach(() => {
  vi.restoreAllMocks()
})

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
  it("renders Ctrl-style modifiers on non-Mac platforms", () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32")
    expect(modDisplay("Cmd+S")).toBe("Ctrl+S")
    expect(modDisplay("Cmd+Alt+N")).toBe("Ctrl+Alt+N")
    expect(modDisplay("Cmd+Shift+K")).toBe("Ctrl+Shift+K")
    expect(modDisplay("Cmd+Alt+Y")).toBe("Ctrl+Alt+Y")
    expect(modDisplay("Cmd+Enter")).toBe("Ctrl+⏎")
    expect(modDisplay("Cmd+Shift+Enter")).toBe("Ctrl+Shift+⏎")
    expect(modDisplay("Cmd+/")).toBe("Ctrl+/")
  })

  it("renders symbol modifiers on macOS", () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel")
    expect(modDisplay("Cmd+S")).toBe("⌘S")
    expect(modDisplay("Cmd+Alt+N")).toBe("⌥⌘N")
    expect(modDisplay("Cmd+Shift+K")).toBe("⇧⌘K")
    expect(modDisplay("Cmd+Alt+Y")).toBe("⌥⌘Y")
    expect(modDisplay("Cmd+Enter")).toBe("⌘⏎")
    expect(modDisplay("Cmd+Shift+Enter")).toBe("⇧⌘⏎")
    expect(modDisplay("Cmd+/")).toBe("⌘/")
  })

  it("renders a bare modifier without a trailing separator", () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32")
    expect(modDisplay("Cmd")).toBe("Ctrl")
    expect(modDisplay("Cmd+Shift")).toBe("Ctrl+Shift")
  })

  it("normalizes legacy symbol strings defensively", () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32")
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
